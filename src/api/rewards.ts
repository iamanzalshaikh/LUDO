import { cfg } from "./config";
import { addDays, ApiError, coins, prisma, utcDay, uuidv7 } from "./core";
import { postLedger } from "./wallet";

export async function streakView(userId: string) {
  const calendar = await cfg<number[]>("daily_calendar");
  const claims = await prisma.dailyClaim.findMany({ where: { userId }, orderBy: { claimDay: "desc" }, take: 8 });
  const last = claims[0];
  const today = utcDay();
  const next = last ? new Date(last.claimedAt.getTime() + 24 * 60 * 60 * 1000) : today;
  const days = calendar.map((amount, index) => {
    const day = index + 1;
    const claim = claims.find((row) => row.streakDay === day && row.claimDay.getTime() >= addDays(today, -6).getTime());
    return { day, coins: amount, claimed: Boolean(claim) };
  });
  return {
    streak_day: last?.streakDay ?? 0,
    claimable: !last || last.claimedAt.getTime() + 24 * 60 * 60 * 1000 <= Date.now(),
    next_claim_at: last ? next.toISOString() : new Date().toISOString(),
    calendar: days,
  };
}

export async function claimDaily(userId: string) {
  const calendar = await cfg<number[]>("daily_calendar");
  const streakBonus = BigInt(await cfg<number>("streak_bonus"));
  const today = utcDay();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    const last = await tx.dailyClaim.findFirst({ where: { userId }, orderBy: { claimedAt: "desc" } });
    if (last && last.claimedAt.getTime() + 24 * 60 * 60 * 1000 > Date.now()) {
      throw new ApiError("CONFLICT", "Daily bonus is not ready yet");
    }
    const yesterday = addDays(today, -1);
    const streak = last && last.claimDay.getTime() === yesterday.getTime() ? (last.streakDay % calendar.length) + 1 : 1;
    const amount = BigInt(calendar[streak - 1] ?? calendar[0]);
    const claim = await tx.dailyClaim.create({
      data: { id: uuidv7(), userId, claimDay: today, streakDay: streak },
    });
    const daily = await postLedger(tx, {
      userId,
      amount,
      reason: "DAILY_BONUS",
      refType: "daily_claim",
      refId: claim.id,
      idempotencyKey: `daily:${userId}:${today.toISOString().slice(0, 10)}`,
    });
    let streakCoins = 0;
    if (streak === calendar.length && streakBonus > 0n) {
      const extra = await postLedger(tx, {
        userId,
        amount: streakBonus,
        reason: "STREAK_BONUS",
        refType: "daily_claim",
        refId: claim.id,
        idempotencyKey: `streak:${userId}:${today.toISOString().slice(0, 10)}`,
      });
      streakCoins = coins(streakBonus);
      void extra;
    }
    return { streak_day: streak, coins: coins(amount), streak_bonus: streakCoins, balance: coins(daily.balance + (streak === calendar.length ? streakBonus : 0n)) };
  });
}

export async function referralView(userId: string, origin: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError("NOT_FOUND", "User not found");
  const reward = await cfg<number>("referral_reward");
  const invited = await prisma.referral.count({ where: { inviterId: userId, status: "rewarded" } });
  return {
    code: user.playerCode,
    link: `${origin}/?ref=${user.playerCode}`,
    reward_coins: reward,
    rewarded_invites: invited,
    receiver: "inviter_after_invitee_first_match",
  };
}

export async function applyReferral(userId: string, code: string) {
  const windowHours = await cfg<number>("referral_window_hours");
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const inviter = await prisma.user.findUnique({ where: { playerCode: code } });
  if (!user || !inviter) throw new ApiError("NOT_FOUND", "Referral code not found");
  if (inviter.id === userId) throw new ApiError("VALIDATION_FAILED", "You cannot use your own code");
  if (Date.now() - user.createdAt.getTime() > windowHours * 60 * 60 * 1000) {
    throw new ApiError("CONFLICT", "Referral codes can only be applied to a new account");
  }
  const existing = await prisma.referral.findUnique({ where: { inviteeId: userId } });
  if (existing) throw new ApiError("CONFLICT", "A referral code is already applied");
  const [inviteeDevice, inviterDevice] = await Promise.all([
    prisma.authProvider.findFirst({ where: { userId, provider: "guest" } }),
    prisma.authProvider.findFirst({ where: { userId: inviter.id, provider: "guest" } }),
  ]);
  const fraud = Boolean(inviteeDevice && inviterDevice && inviteeDevice.providerUid === inviterDevice.providerUid);
  await prisma.referral.create({
    data: { id: uuidv7(), inviterId: inviter.id, inviteeId: userId, status: fraud ? "blocked" : "pending", fraudFlag: fraud },
  });
  return { applied: true, fraud_flag: fraud, reward_after: "first_settled_match" };
}

export async function adCallback(raw: string, signature: string | null, body: { network_txn_id?: string; user_id?: string }) {
  const secret = process.env.AD_CALLBACK_SECRET;
  if (!secret) throw new ApiError("FORBIDDEN", "Ad callbacks are not configured");
  const { hmacHex, safeEqual } = await import("./core");
  if (!signature || !safeEqual(signature, hmacHex(secret, raw))) throw new ApiError("UNAUTHENTICATED", "Ad signature was rejected");
  if (!body.network_txn_id || !body.user_id) throw new ApiError("VALIDATION_FAILED", "network_txn_id and user_id are required");
  const coinsReward = BigInt(await cfg<number>("ad_reward_coins"));
  const cap = await cfg<number>("ad_daily_cap");
  const userId = body.user_id;
  const txn = body.network_txn_id;
  return prisma.$transaction(async (tx) => {
    // Lock the wallet so parallel callbacks cannot both slip under the daily cap.
    await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    const existing = await tx.adReward.findUnique({ where: { networkTxnId: txn } });
    if (existing) return { credited: false, replay: true, coins: coins(existing.coins) };
    const count = await tx.adReward.count({ where: { userId, verifiedAt: { gte: utcDay() } } });
    if (count >= cap) throw new ApiError("CONFLICT", "Daily ad reward cap reached");
    await tx.adReward.create({ data: { id: uuidv7(), userId, networkTxnId: txn, coins: coinsReward } });
    await postLedger(tx, { userId, amount: coinsReward, reason: "AD_REWARD", refType: "ad_reward", refId: txn, idempotencyKey: `ad:${txn}` });
    return { credited: true, coins: coins(coinsReward) };
  });
}
