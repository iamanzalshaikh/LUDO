import { cfg } from "./config";
import { ApiError, coins, hmacHex, prisma, safeEqual, uuidv7 } from "./core";
import { postLedger } from "./wallet";

type Pack = { product_id: string; coins: number; amount_minor: number; currency: string; title: string };
type Plan = { id: string; title: string; days: number; amount_minor: number; currency: string; product_id: string };

const PROVIDER = "razorpay";

function keys() {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (process.env.PAYMENT_GATEWAY !== "RAZORPAY" || !id || !secret) throw new ApiError("PURCHASE_INVALID", "Payments are not set up yet");
  return { id, secret };
}

async function razorpay<T>(path: string, body?: unknown): Promise<T> {
  const { id, secret } = keys();
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) {
    console.error(JSON.stringify({ level: "error", at: "razorpay", path: path.split("/")[1], status: res?.status ?? 0 }));
    throw new ApiError("UNAVAILABLE", "The payment service is not responding. Try again in a moment.");
  }
  return res.json() as Promise<T>;
}

/** Prices always come from the server's own list, never from the app. */
async function product(productId: string) {
  const pack = (await cfg<Pack[]>("coin_packs")).find((row) => row.product_id === productId);
  if (pack) return { pack, plan: null, amount: pack.amount_minor, currency: pack.currency, title: `${pack.coins.toLocaleString("en-IN")} coins` };
  const plans = [...(await cfg<Plan[]>("vip_plans")), await cfg<Plan>("ad_free_plan")];
  const plan = plans.find((row) => row.product_id === productId);
  if (!plan) throw new ApiError("PURCHASE_INVALID", "Unknown product");
  return { pack: null, plan, amount: plan.amount_minor, currency: plan.currency, title: plan.title };
}

export async function createOrder(userId: string, productId: string) {
  const { id: keyId } = keys();
  const item = await product(productId);
  const order = await razorpay<{ id: string }>("/orders", { amount: item.amount, currency: item.currency, payment_capture: 1, notes: { product_id: productId } });
  // Recorded before any money moves, so a payment can always be traced back to its buyer.
  await prisma.purchase.create({
    data: { id: uuidv7(), userId, provider: PROVIDER, providerTxnId: order.id, productId, amountMinor: item.amount, currency: item.currency, status: "created", coinsGranted: 0, invoiceNumber: `INV-${order.id.replace("order_", "")}`.toUpperCase() },
  });
  return { key_id: keyId, order_id: order.id, amount: item.amount, currency: item.currency, title: item.title };
}

/** Gives what was bought, exactly once however many times it is called. */
async function grant(orderId: string) {
  const purchase = await prisma.purchase.findUnique({ where: { provider_providerTxnId: { provider: PROVIDER, providerTxnId: orderId } } });
  if (!purchase) throw new ApiError("NOT_FOUND", "Purchase not found");
  if (purchase.status !== "created") return { status: purchase.status, coins_granted: coins(purchase.coinsGranted) };
  const item = await product(purchase.productId);
  return prisma.$transaction(async (tx) => {
    const granted = BigInt(item.pack?.coins ?? 0);
    const claimed = await tx.purchase.updateMany({ where: { id: purchase.id, status: "created" }, data: { status: "verified", coinsGranted: granted } });
    if (!claimed.count) return { status: "verified", coins_granted: coins(granted) };
    if (item.pack) {
      await postLedger(tx, { userId: purchase.userId, amount: granted, reason: "PURCHASE", refType: "purchase", refId: purchase.id, idempotencyKey: `purchase:${PROVIDER}:${orderId}` });
    }
    if (item.plan) {
      // Buying again while a plan is running adds the days on the end.
      const running = await tx.membership.findFirst({ where: { userId: purchase.userId, planId: item.plan.id, endsAt: { gt: new Date() } }, orderBy: { endsAt: "desc" } });
      const start = running?.endsAt ?? new Date();
      await tx.membership.create({
        data: { id: uuidv7(), userId: purchase.userId, planId: item.plan.id, startsAt: start, endsAt: new Date(start.getTime() + item.plan.days * 86_400_000), sourcePurchaseId: purchase.id },
      });
    }
    return { status: "verified", coins_granted: coins(granted) };
  });
}

/** Asks Razorpay itself whether the money arrived. */
async function isPaid(orderId: string, amount: number) {
  const order = await razorpay<{ status: string; amount_paid: number }>(`/orders/${encodeURIComponent(orderId)}`);
  return order.status === "paid" && order.amount_paid >= amount;
}

export async function confirmPayment(userId: string, body: { order_id: string; payment_id: string; signature: string }) {
  if (!safeEqual(hmacHex(keys().secret, `${body.order_id}|${body.payment_id}`), body.signature)) {
    throw new ApiError("PURCHASE_INVALID", "This payment could not be verified");
  }
  const purchase = await prisma.purchase.findUnique({ where: { provider_providerTxnId: { provider: PROVIDER, providerTxnId: body.order_id } } });
  if (!purchase || purchase.userId !== userId) throw new ApiError("NOT_FOUND", "Purchase not found");
  if (purchase.status === "created" && !(await isPaid(body.order_id, purchase.amountMinor))) {
    return { status: "pending", coins_granted: 0 };
  }
  return grant(body.order_id);
}

/** Covers a payment whose app was closed before it could report back. */
export async function reconcile(userId: string) {
  const open = await prisma.purchase.findMany({
    where: { userId, provider: PROVIDER, status: "created", createdAt: { gt: new Date(Date.now() - 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  let granted = 0;
  for (const purchase of open) {
    if (await isPaid(purchase.providerTxnId, purchase.amountMinor)) {
      await grant(purchase.providerTxnId);
      granted += 1;
    }
  }
  return { granted };
}

export async function razorpayWebhook(raw: string, signature: string | null) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw new ApiError("FORBIDDEN", "Payment webhooks are not configured");
  if (!signature || !safeEqual(signature, hmacHex(secret, raw))) throw new ApiError("UNAUTHENTICATED", "Webhook signature was rejected");
  const event = JSON.parse(raw) as { event?: string; payload?: { order?: { entity?: { id?: string } } } };
  const orderId = event.payload?.order?.entity?.id;
  if (event.event !== "order.paid" || !orderId) return { ignored: true };
  return grant(orderId);
}
