import { RtcRole, RtcTokenBuilder } from "agora-token";
import { cfg } from "./config";
import { ApiError, prisma, uuidv7 } from "./core";
import { chatSent } from "./live";
import { isOnline } from "./presence";
import { postLedger } from "./wallet";

function pair(a: string, b: string) {
  return a < b ? [a, b] : [b, a];
}

async function blocked(a: string, b: string) {
  const row = await prisma.block.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } });
  return Boolean(row);
}

export async function listFriends(userId: string) {
  const rows = await prisma.friendship.findMany({ where: { OR: [{ userLow: userId }, { userHigh: userId }] } });
  const ids = rows.map((row) => (row.userLow === userId ? row.userHigh : row.userLow));
  const [users, chats, playing] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } } }),
    prisma.chat.findMany({ where: { OR: [{ userLow: userId }, { userHigh: userId }] } }),
    prisma.matchPlayer.findMany({ where: { userId: { in: ids }, match: { status: "running" } }, select: { userId: true } }),
  ]);
  const busy = new Set(playing.map((row) => row.userId));
  const byId = new Map(users.map((user) => [user.id, user]));
  return {
    data: rows.map((row) => {
      const otherId = row.userLow === userId ? row.userHigh : row.userLow;
      const other = byId.get(otherId);
      const chat = chats.find((item) => item.userLow === row.userLow && item.userHigh === row.userHigh);
      return {
        user_id: otherId,
        player_code: other?.playerCode,
        display_name: other?.displayName,
        status: row.status,
        incoming: row.status === "pending" && row.requestedBy !== userId,
        chat_id: chat?.id ?? null,
        // Presence is shared only between accepted friends.
        presence: row.status !== "accepted" ? null : busy.has(otherId) ? "in_game" : isOnline(otherId) ? "online" : "offline",
      };
    }),
  };
}

export async function requestFriend(userId: string, playerCode: string) {
  const other = await prisma.user.findUnique({ where: { playerCode } });
  if (!other) throw new ApiError("NOT_FOUND", "Player not found");
  if (other.id === userId) throw new ApiError("VALIDATION_FAILED", "You cannot add yourself");
  if (await blocked(userId, other.id)) throw new ApiError("FORBIDDEN", "This player is blocked");
  const [low, high] = pair(userId, other.id);
  const existing = await prisma.friendship.findUnique({ where: { userLow_userHigh: { userLow: low, userHigh: high } } });
  if (existing?.status === "accepted") throw new ApiError("CONFLICT", "Already friends");
  if (existing?.status === "pending") return { status: "pending", user_id: other.id };
  await prisma.friendship.upsert({
    where: { userLow_userHigh: { userLow: low, userHigh: high } },
    create: { userLow: low, userHigh: high, requestedBy: userId, status: "pending" },
    update: { requestedBy: userId, status: "pending" },
  });
  if ((other.notificationPrefs as { social?: boolean } | null)?.social !== false) {
    const me = await prisma.user.findUnique({ where: { id: userId } });
    await prisma.notification.create({
      data: { id: uuidv7(), userId: other.id, category: "social", title: "Friend request", body: `${me?.displayName ?? "A player"} wants to be your friend. Open Friends to accept or reject.`, status: "stored" },
    });
  }
  return { status: "pending", user_id: other.id };
}

async function ensureChat(low: string, high: string) {
  return prisma.chat.upsert({
    where: { userLow_userHigh: { userLow: low, userHigh: high } },
    create: { id: uuidv7(), type: "direct", userLow: low, userHigh: high },
    update: {},
  });
}

export async function acceptFriend(userId: string, otherId: string) {
  const [low, high] = pair(userId, otherId);
  const row = await prisma.friendship.findUnique({ where: { userLow_userHigh: { userLow: low, userHigh: high } } });
  if (!row || row.status !== "pending" || row.requestedBy === userId) throw new ApiError("NOT_FOUND", "Friend request not found");
  await prisma.friendship.update({ where: { userLow_userHigh: { userLow: low, userHigh: high } }, data: { status: "accepted" } });
  const chat = await ensureChat(low, high);
  return { status: "accepted", chat_id: chat.id };
}

export async function declineFriend(userId: string, otherId: string) {
  const [low, high] = pair(userId, otherId);
  const row = await prisma.friendship.findUnique({ where: { userLow_userHigh: { userLow: low, userHigh: high } } });
  if (!row) throw new ApiError("NOT_FOUND", "Friend request not found");
  await prisma.friendship.delete({ where: { userLow_userHigh: { userLow: low, userHigh: high } } });
  return { status: "declined" };
}

export async function blockUser(userId: string, otherId: string) {
  if (userId === otherId) throw new ApiError("VALIDATION_FAILED", "You cannot block yourself");
  await prisma.block.upsert({
    where: { blockerId_blockedId: { blockerId: userId, blockedId: otherId } },
    create: { blockerId: userId, blockedId: otherId },
    update: {},
  });
  const [low, high] = pair(userId, otherId);
  await prisma.friendship.deleteMany({ where: { userLow: low, userHigh: high } });
  return { blocked: true };
}

export async function unblockUser(userId: string, otherId: string) {
  await prisma.block.deleteMany({ where: { blockerId: userId, blockedId: otherId } });
  return { blocked: false };
}

export async function assertChatMember(userId: string, chatId: string) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!chat || (chat.userLow !== userId && chat.userHigh !== userId)) throw new ApiError("NOT_FOUND", "Chat not found");
  const other = chat.userLow === userId ? chat.userHigh : chat.userLow;
  if (other && (await blocked(userId, other))) throw new ApiError("FORBIDDEN", "This player is blocked");
  return chat;
}

export async function chatMessages(userId: string, chatId: string, cursor: string | null, limit: number) {
  await assertChatMember(userId, chatId);
  const take = Math.min(Math.max(limit, 1), 100);
  const rows = await prisma.message.findMany({
    where: { chatId, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: take + 1,
  });
  const page = rows.slice(0, take).reverse();
  return {
    data: page.map((row) => ({
      id: row.id,
      sender_id: row.senderId,
      body: row.body,
      created_at: row.createdAt.toISOString(),
      read_at: row.readAt?.toISOString() ?? null,
    })),
    next_cursor: rows.length > take ? rows[take - 1].id : null,
  };
}

export async function sendChat(userId: string, chatId: string, body: string, clientMsgId: string) {
  const chat = await assertChatMember(userId, chatId);
  const max = await cfg<number>("chat_body_max");
  const text = body.trim();
  if (!text || text.length > max) throw new ApiError("VALIDATION_FAILED", `Message must be 1 to ${max} characters`);
  const existing = await prisma.message.findUnique({ where: { chatId_clientMsgId: { chatId, clientMsgId } } });
  if (existing) {
    return { id: existing.id, chat_id: chatId, sender_id: existing.senderId, body: existing.body, created_at: existing.createdAt.toISOString() };
  }
  const message = await prisma.message.create({
    data: { id: uuidv7(), chatId, senderId: userId, body: text, clientMsgId },
  });
  const other = chat.userLow === userId ? chat.userHigh : chat.userLow;
  if (other) {
    const prefs = (await prisma.user.findUnique({ where: { id: other } }))?.notificationPrefs as { social?: boolean } | null;
    if (prefs?.social !== false) {
      await prisma.notification.create({
        data: { id: uuidv7(), userId: other, category: "social", title: "New message", body: text.slice(0, 80), status: "stored" },
      });
    }
  }
  const sent = { id: message.id, chat_id: chatId, sender_id: userId, body: text, created_at: message.createdAt.toISOString() };
  chatSent(chatId, sent);
  return sent;
}

export async function reportUser(reporterId: string, targetUserId: string, reason: string, messageId?: string) {
  if (!reason.trim()) throw new ApiError("VALIDATION_FAILED", "A reason is required");
  const report = await prisma.report.create({
    data: { id: uuidv7(), reporterId, targetUserId, reason: reason.slice(0, 500), messageId: messageId ?? null },
  });
  return { id: report.id, status: report.status };
}

export async function callToken(userId: string, peerId: string | null, matchId: string | null) {
  const vip = await prisma.membership.findFirst({ where: { userId, planId: { startsWith: "vip" }, endsAt: { gt: new Date() } } });
  if (!vip) throw new ApiError("FORBIDDEN", "Voice and video need an active VIP plan");
  if (matchId) {
    const seated = await prisma.matchPlayer.findUnique({ where: { matchId_userId: { matchId, userId } } });
    if (!seated) throw new ApiError("FORBIDDEN", "You are not in that room");
  } else if (peerId) {
    if (await blocked(userId, peerId)) throw new ApiError("FORBIDDEN", "This player is blocked");
    const [low, high] = pair(userId, peerId);
    const friend = await prisma.friendship.findUnique({ where: { userLow_userHigh: { userLow: low, userHigh: high } } });
    if (!friend || friend.status !== "accepted") throw new ApiError("FORBIDDEN", "Calls are limited to friends");
  } else {
    throw new ApiError("VALIDATION_FAILED", "peer_id or match_id is required");
  }
  if (!process.env.AGORA_APP_ID || !process.env.AGORA_APP_CERTIFICATE) {
    throw new ApiError("FORBIDDEN", "Voice and video are not configured");
  }
  const channel = matchId ? `match_${matchId}` : `dm_${[userId, peerId].sort().join("_").slice(0, 48)}`;
  const ttl = 60 * 10;
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const token = RtcTokenBuilder.buildTokenWithUserAccount(
    process.env.AGORA_APP_ID, process.env.AGORA_APP_CERTIFICATE, channel, userId, RtcRole.PUBLISHER, ttl, ttl,
  );
  return { token, channel, app_id: process.env.AGORA_APP_ID, uid: userId, expires_at: new Date(expires * 1000).toISOString() };
}

const CATEGORIES = ["matches", "rewards", "social", "marketing"];

export async function notificationSettings(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const prefs = (user?.notificationPrefs ?? {}) as Record<string, boolean>;
  return { data: CATEGORIES.map((category) => ({ category, enabled: prefs[category] !== false })) };
}

export async function updateNotificationSettings(userId: string, patch: Record<string, boolean>) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const prefs = { ...((user?.notificationPrefs ?? {}) as Record<string, boolean>) };
  for (const category of CATEGORIES) {
    if (typeof patch[category] === "boolean") prefs[category] = patch[category];
  }
  await prisma.user.update({ where: { id: userId }, data: { notificationPrefs: prefs } });
  return notificationSettings(userId);
}

export async function listTournaments(status: string | null, userId?: string) {
  const rows = await prisma.tournament.findMany({
    where: status ? { status } : { status: { in: ["open", "locked", "finished", "approved"] } },
    orderBy: { startsAt: "asc" },
    include: { entries: { where: { status: "joined" }, select: { userId: true } } },
  });
  const order = ["open", "locked", "finished", "approved"];
  rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return {
    data: rows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      entry_coins: row.entryCoins,
      player_cap: row.playerCap,
      players: row.entries.length,
      joined: row.entries.some((entry) => entry.userId === userId),
      starts_at: row.startsAt.toISOString(),
      prize_pool_coins: Number(row.prizePoolCoins),
      vip_only: row.vipOnly,
    })),
  };
}

export async function joinTournament(userId: string, tournamentId: string) {
  return prisma.$transaction(async (tx) => {
    // Only this player is locked for most of the work, so a crowd can join at once.
    await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    const tournament = await tx.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament || tournament.status !== "open") throw new ApiError("CONFLICT", "Tournament is not open");
    if (tournament.vipOnly) {
      const vip = await tx.membership.findFirst({ where: { userId, planId: { startsWith: "vip" }, endsAt: { gt: new Date() } } });
      if (!vip) throw new ApiError("FORBIDDEN", "This tournament is VIP only");
    }
    const mine = await tx.tournamentEntry.findUnique({ where: { tournamentId_userId: { tournamentId, userId } } });
    if (mine?.status === "joined") return { joined: true, replay: true };
    const fee = BigInt(tournament.entryCoins);
    if (fee > 0n) {
      // Each re-entry needs a fresh key, otherwise leaving and rejoining would be free.
      const attempt = await tx.walletLedger.count({ where: { userId, refId: tournamentId, reason: "TOURNAMENT_ENTRY" } });
      await postLedger(tx, {
        userId,
        amount: -fee,
        reason: "TOURNAMENT_ENTRY",
        refType: "tournament",
        refId: tournamentId,
        idempotencyKey: `tournament:${tournamentId}:entry:${userId}:${attempt}`,
      });
    } else {
      // A free tournament has no pool to measure, so the row is locked and its entries counted.
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId}::uuid FOR UPDATE`;
      const count = await tx.tournamentEntry.count({ where: { tournamentId, status: "joined" } });
      if (count >= tournament.playerCap) throw new ApiError("CONFLICT", "Tournament is full");
    }
    await tx.tournamentEntry.upsert({
      where: { tournamentId_userId: { tournamentId, userId } },
      create: { id: uuidv7(), tournamentId, userId, status: "joined" },
      update: { status: "joined" },
    });
    // Last, so the shared row is locked only briefly. The pool shows how many places are taken,
    // and Postgres re-checks this condition after waiting, so the cap cannot be overshot.
    const taken = await tx.tournament.updateMany({
      where: { id: tournamentId, status: "open", ...(fee > 0n ? { prizePoolCoins: { lt: fee * BigInt(tournament.playerCap) } } : {}) },
      data: { prizePoolCoins: { increment: fee } },
    });
    if (!taken.count) throw new ApiError("CONFLICT", "Tournament is full");
    return { joined: true };
  });
}

export async function leaveTournament(userId: string, tournamentId: string) {
  return prisma.$transaction(async (tx) => {
    // Same lock order as joining: player first, then tournament.
    await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId}::uuid FOR UPDATE`;
    const tournament = await tx.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament || !["open", "draft"].includes(tournament.status)) throw new ApiError("CONFLICT", "Tournament entries are locked");
    const entry = await tx.tournamentEntry.findUnique({ where: { tournamentId_userId: { tournamentId, userId } } });
    if (!entry || entry.status !== "joined") throw new ApiError("NOT_FOUND", "You are not in this tournament");
    const attempt = await tx.walletLedger.count({ where: { userId, refId: tournamentId, reason: "TOURNAMENT_REFUND" } });
    if (tournament.entryCoins > 0) {
      await postLedger(tx, {
        userId,
        amount: BigInt(tournament.entryCoins),
        reason: "TOURNAMENT_REFUND",
        refType: "tournament",
        refId: tournamentId,
        idempotencyKey: `tournament:${tournamentId}:refund:${userId}:${attempt}`,
      });
    }
    await tx.tournamentEntry.update({ where: { id: entry.id }, data: { status: "left" } });
    await tx.tournament.update({ where: { id: tournamentId }, data: { prizePoolCoins: { decrement: BigInt(tournament.entryCoins) } } });
    return { left: true, refunded: tournament.entryCoins };
  });
}

export async function tournamentRanking(tournamentId: string) {
  const entries = await prisma.tournamentEntry.findMany({
    where: { tournamentId, status: { in: ["joined", "finished"] } },
    orderBy: [{ rank: "asc" }, { id: "asc" }],
  });
  const users = await prisma.user.findMany({ where: { id: { in: entries.map((entry) => entry.userId) } } });
  const names = new Map(users.map((user) => [user.id, user]));
  return {
    data: entries.map((entry, index) => ({
      rank: entry.rank ?? index + 1,
      user_id: entry.userId,
      display_name: names.get(entry.userId)?.displayName,
      player_code: names.get(entry.userId)?.playerCode,
      prize_coins: Number(entry.prizeCoins),
      status: entry.status,
    })),
  };
}
