import { cfg } from "./config";
import { ApiError, coins, hmacHex, prisma, safeEqual, uuidv7 } from "./core";
import { postLedger } from "./wallet";

type Pack = { product_id: string; coins: number; amount_minor: number; currency: string; title: string };
type Plan = { id: string; title: string; days: number; amount_minor: number; currency: string; product_id: string };

function invoice() {
  return `INV-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`.toUpperCase();
}

export async function storePacks() {
  return { data: await cfg<Pack[]>("coin_packs") };
}

export async function verifyPurchase(userId: string, body: { provider?: string; product_id?: string; receipt?: string; provider_txn_id?: string }) {
  const provider = body.provider ?? "";
  const productId = body.product_id ?? "";
  const txn = body.provider_txn_id ?? "";
  const receipt = body.receipt ?? "";
  if (!["google_play", "app_store"].includes(provider) || !productId || !txn || !receipt) {
    throw new ApiError("VALIDATION_FAILED", "provider, product_id, provider_txn_id and receipt are required");
  }
  const packs = await cfg<Pack[]>("coin_packs");
  const vip = await cfg<Plan[]>("vip_plans");
  const adFree = await cfg<Plan>("ad_free_plan");
  const pack = packs.find((row) => row.product_id === productId);
  const plan = vip.find((row) => row.product_id === productId) ?? (adFree.product_id === productId ? adFree : null);
  if (!pack && !plan) throw new ApiError("PURCHASE_INVALID", "Unknown product");

  const prior = await prisma.purchase.findUnique({ where: { provider_providerTxnId: { provider, providerTxnId: txn } } });
  if (prior) {
    return { replay: true, status: prior.status, coins_granted: coins(prior.coinsGranted), invoice_number: prior.invoiceNumber };
  }

  // Placeholder verifier: replace with Google Play / App Store server verification before launch.
  const secret = process.env.STORE_RECEIPT_SECRET;
  if (!secret) throw new ApiError("PURCHASE_INVALID", "Store purchases are not configured yet");
  const expected = hmacHex(secret, `${provider}:${productId}:${txn}`);
  const valid = safeEqual(expected, receipt);
  if (!valid) {
    const failed = await prisma.purchase.create({
      data: {
        id: uuidv7(),
        userId,
        provider,
        providerTxnId: txn,
        productId,
        amountMinor: pack?.amount_minor ?? plan?.amount_minor ?? 0,
        currency: pack?.currency ?? plan?.currency ?? "INR",
        status: "failed",
        coinsGranted: 0,
        invoiceNumber: invoice(),
      },
    });
    return { replay: false, status: failed.status, coins_granted: 0, invoice_number: failed.invoiceNumber };
  }

  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.create({
      data: {
        id: uuidv7(),
        userId,
        provider,
        providerTxnId: txn,
        productId,
        amountMinor: pack?.amount_minor ?? plan!.amount_minor,
        currency: pack?.currency ?? plan!.currency,
        status: "verified",
        coinsGranted: BigInt(pack?.coins ?? 0),
        invoiceNumber: invoice(),
      },
    });
    if (pack) {
      await postLedger(tx, {
        userId,
        amount: BigInt(pack.coins),
        reason: "PURCHASE",
        refType: "purchase",
        refId: purchase.id,
        idempotencyKey: `purchase:${provider}:${txn}`,
      });
    }
    if (plan) {
      const start = new Date();
      await tx.membership.create({
        data: {
          id: uuidv7(),
          userId,
          planId: plan.id,
          startsAt: start,
          endsAt: new Date(start.getTime() + plan.days * 24 * 60 * 60 * 1000),
          sourcePurchaseId: purchase.id,
        },
      });
    }
    return { replay: false, status: "verified", coins_granted: pack?.coins ?? 0, invoice_number: purchase.invoiceNumber };
  });
}

export async function paymentWebhook(raw: string, signature: string | null) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) throw new ApiError("FORBIDDEN", "Payment webhooks are not configured");
  if (!signature || !safeEqual(signature, hmacHex(secret, raw))) throw new ApiError("UNAUTHENTICATED", "Webhook signature was rejected");
  const event = JSON.parse(raw) as { event_id?: string; provider?: string; provider_txn_id?: string; status?: string; type?: string };
  if (!event.event_id) throw new ApiError("VALIDATION_FAILED", "event_id is required");
  const seen = await prisma.paymentEvent.findUnique({ where: { eventId: event.event_id } });
  if (seen) return { replay: true };
  await prisma.$transaction(async (tx) => {
    await tx.paymentEvent.create({
      data: { id: uuidv7(), eventId: event.event_id!, provider: event.provider ?? "gateway", payload: event },
    });
    if (event.status !== "refunded" || !event.provider || !event.provider_txn_id) return;
    const purchase = await tx.purchase.findUnique({
      where: { provider_providerTxnId: { provider: event.provider, providerTxnId: event.provider_txn_id } },
    });
    if (!purchase || purchase.status !== "verified" || purchase.coinsGranted <= 0n) return;
    await tx.purchase.update({ where: { id: purchase.id }, data: { status: "refunded" } });
    try {
      await postLedger(tx, {
        userId: purchase.userId,
        amount: -purchase.coinsGranted,
        reason: "PURCHASE",
        refType: "purchase_refund",
        refId: purchase.id,
        idempotencyKey: `purchase-refund:${purchase.provider}:${purchase.providerTxnId}`,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "INSUFFICIENT_COINS") throw error;
      await tx.user.update({ where: { id: purchase.userId }, data: { status: "frozen" } });
    }
  });
  return { replay: false, stored: true };
}

export async function myPurchases(userId: string, cursor: string | null, limit: number) {
  const take = Math.min(Math.max(limit, 1), 100);
  const rows = await prisma.purchase.findMany({
    where: { userId, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: take + 1,
  });
  const page = rows.slice(0, take);
  return {
    data: page.map((row) => ({
      id: row.id,
      provider: row.provider,
      product_id: row.productId,
      amount_minor: row.amountMinor,
      currency: row.currency,
      status: row.status,
      coins_granted: coins(row.coinsGranted),
      invoice_number: row.invoiceNumber,
      created_at: row.createdAt.toISOString(),
    })),
    next_cursor: rows.length > take ? page[page.length - 1].id : null,
  };
}

export async function membershipView(userId: string) {
  const now = new Date();
  const [plans, adFree, rows] = await Promise.all([
    cfg<Plan[]>("vip_plans"),
    cfg<Plan>("ad_free_plan"),
    prisma.membership.findMany({ where: { userId, endsAt: { gt: now } }, orderBy: { endsAt: "desc" } }),
  ]);
  return {
    plans,
    ad_free_plan: adFree,
    active: rows.map((row) => ({ plan_id: row.planId, starts_at: row.startsAt.toISOString(), ends_at: row.endsAt.toISOString() })),
    vip: rows.some((row) => row.planId.startsWith("vip")),
    ad_free: rows.some((row) => row.planId.startsWith("ad_free")),
  };
}

export async function expireMemberships() {
  const removed = await prisma.queueEntry.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - (await cfg<number>("queue_timeout_seconds")) * 1000) } },
  });
  return { expired_queue_entries: removed.count };
}
