import { Prisma } from "@prisma/client";
import { ApiError, coins, prisma, uuidv7 } from "./core";

export const REASONS = [
  "SIGNUP_BONUS",
  "DAILY_BONUS",
  "STREAK_BONUS",
  "REFERRAL",
  "AD_REWARD",
  "PURCHASE",
  "ITEM_PURCHASE",
  "MATCH_ENTRY",
  "MATCH_REFUND",
  "MATCH_WIN",
  "TOURNAMENT_ENTRY",
  "TOURNAMENT_REFUND",
  "TOURNAMENT_PRIZE",
  "ADMIN_ADJUST",
] as const;

export type Reason = (typeof REASONS)[number];

type Tx = Prisma.TransactionClient;

export async function balanceOf(tx: Tx | typeof prisma, userId: string) {
  const sum = await tx.walletLedger.aggregate({ where: { userId }, _sum: { amount: true } });
  return sum._sum.amount ?? 0n;
}

export async function postLedger(
  tx: Tx,
  input: { userId: string; amount: bigint; reason: Reason; refType: string; refId: string; idempotencyKey: string },
) {
  if (input.amount === 0n) throw new ApiError("VALIDATION_FAILED", "Ledger amount cannot be zero");
  // Lock first so two requests with the same key cannot both pass the replay check.
  await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ${input.userId}::uuid FOR UPDATE`;
  const existing = await tx.walletLedger.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { created: false, balance: await balanceOf(tx, input.userId), row: existing };

  const user = await tx.user.findUnique({ where: { id: input.userId } });
  if (!user) throw new ApiError("NOT_FOUND", "User not found");
  // Blocked players still receive refunds and winnings already owed, so settlement never fails.
  if (user.status === "blocked" && input.amount < 0n && input.reason !== "ADMIN_ADJUST" && input.reason !== "PURCHASE") throw new ApiError("FORBIDDEN", "Account is blocked");
  if (user.status === "frozen" && input.amount < 0n && input.reason !== "MATCH_REFUND" && input.reason !== "TOURNAMENT_REFUND") {
    throw new ApiError("FORBIDDEN", "Account is frozen");
  }

  const balance = await balanceOf(tx, input.userId);
  if (input.amount < 0n && balance + input.amount < 0n) {
    if (input.reason === "ADMIN_ADJUST" || input.reason === "PURCHASE") {
      await tx.user.update({ where: { id: input.userId }, data: { status: "frozen" } });
    }
    throw new ApiError("INSUFFICIENT_COINS", "Not enough coins");
  }
  const row = await tx.walletLedger.create({
    data: {
      id: uuidv7(),
      userId: input.userId,
      amount: input.amount,
      reason: input.reason,
      refType: input.refType,
      refId: input.refId,
      idempotencyKey: input.idempotencyKey,
    },
  });
  return { created: true, balance: balance + input.amount, row };
}

export async function walletView(userId: string) {
  const balance = await balanceOf(prisma, userId);
  return { balance: coins(balance), currency: "COIN" };
}

export async function ledgerPage(userId: string, cursor: string | null, limit: number) {
  const take = Math.min(Math.max(limit, 1), 100);
  const rows = await prisma.walletLedger.findMany({
    where: { userId, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: take + 1,
  });
  const page = rows.slice(0, take);
  return {
    data: page.map((row) => ({
      id: row.id,
      amount: coins(row.amount),
      reason: row.reason,
      ref_type: row.refType,
      ref_id: row.refId,
      created_at: row.createdAt.toISOString(),
    })),
    next_cursor: rows.length > take ? page[page.length - 1].id : null,
  };
}
