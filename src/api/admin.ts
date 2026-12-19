import { forgetSessions } from "./auth";
import { Prisma } from "@prisma/client";
import { allConfig, cfg, clearConfigCache, setConfig } from "./config";
import { hashAdminPassword } from "./auth";
import { ApiError, audit, coins, prisma, uuidv7 } from "./core";
import { leaderboard } from "./matches";
import { postLedger } from "./wallet";

type Admin = { id: string; role: string };

function assertRole(admin: Admin, roles: string[]) {
  if (admin.role === "super_admin" || roles.includes(admin.role)) return;
  throw new ApiError("FORBIDDEN", "Your role cannot do that");
}

export async function dashboard() {
  const day = new Date();
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const [users, signups, activeGames, running, purchases, monthPurchases] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: start } } }),
    prisma.game.count({ where: { enabled: true } }),
    prisma.tournament.count({ where: { status: { in: ["open", "locked"] } } }),
    prisma.purchase.aggregate({ where: { status: "verified", createdAt: { gte: start } }, _sum: { amountMinor: true } }),
    prisma.purchase.aggregate({ where: { status: "verified", createdAt: { gte: month } }, _sum: { amountMinor: true } }),
  ]);
  const week = new Date(start.getTime() - 6 * 86400000);
  const [newUsers, flows] = await Promise.all([
    prisma.user.findMany({ where: { createdAt: { gte: week } }, select: { createdAt: true } }),
    prisma.walletLedger.findMany({ where: { createdAt: { gte: week } }, select: { createdAt: true, amount: true } }),
  ]);
  const series = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(week.getTime() + i * 86400000).toISOString().slice(0, 10);
    const on = (date: Date) => date.toISOString().slice(0, 10) === day;
    const today = flows.filter((row) => on(row.createdAt));
    return {
      day,
      signups: newUsers.filter((row) => on(row.createdAt)).length,
      coins_in: coins(today.reduce((sum, row) => (row.amount > 0n ? sum + row.amount : sum), 0n)),
      coins_out: coins(today.reduce((sum, row) => (row.amount < 0n ? sum - row.amount : sum), 0n)),
    };
  });
  const live = await prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } });
  return {
    live_sessions: live,
    users,
    signups_today: signups,
    revenue_today_minor: purchases._sum.amountMinor ?? 0,
    revenue_month_minor: monthPurchases._sum.amountMinor ?? 0,
    active_games: activeGames,
    running_tournaments: running,
    series,
  };
}

export async function searchUsers(q: string, cursor: string | null) {
  const where = q
    ? { OR: [{ playerCode: q }, { displayName: { contains: q, mode: "insensitive" as const } }, ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q) ? [{ id: q }] : [])] }
    : {};
  const rows = await prisma.user.findMany({
    where,
    orderBy: { id: "desc" },
    take: 31,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, 30);
  return {
    data: page.map((user) => ({
      id: user.id,
      player_code: user.playerCode,
      display_name: user.displayName,
      status: user.status,
      created_at: user.createdAt.toISOString(),
    })),
    next_cursor: rows.length > 30 ? page[page.length - 1].id : null,
  };
}

export async function userDetail(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, include: { providers: true, wallet: true } });
  if (!user) throw new ApiError("NOT_FOUND", "User not found");
  const [ledger, matches] = await Promise.all([
    prisma.walletLedger.findMany({ where: { userId: id }, orderBy: { id: "desc" }, take: 20 }),
    prisma.matchPlayer.findMany({ where: { userId: id }, orderBy: { matchId: "desc" }, take: 10, include: { match: true } }),
  ]);
  const sum = ledger.reduce((total, row) => total + row.amount, 0n);
  const full = await prisma.walletLedger.aggregate({ where: { userId: id }, _sum: { amount: true } });
  return {
    id: user.id,
    player_code: user.playerCode,
    display_name: user.displayName,
    status: user.status,
    language: user.language,
    country: user.country,
    providers: user.providers.map((row) => row.provider),
    balance: coins(full._sum.amount ?? 0n),
    recent_ledger: ledger.map((row) => ({ id: row.id, amount: coins(row.amount), reason: row.reason, created_at: row.createdAt.toISOString() })),
    recent_matches: matches.map((row) => ({ match_id: row.matchId, status: row.match.status, rank: row.finalRank, payout: coins(row.payoutCoins) })),
    ledger_sample_matches_balance: coins(sum),
  };
}

export async function setBlock(admin: Admin, userId: string, blocked: boolean, ip: string) {
  assertRole(admin, ["support"]);
  const done = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError("NOT_FOUND", "User not found");
    const status = blocked ? "blocked" : "active";
    await tx.user.update({ where: { id: userId }, data: { status } });
    if (blocked) await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(tx, { actorId: admin.id, action: blocked ? "USER_BLOCK" : "USER_UNBLOCK", targetType: "user", targetId: userId, before: { status: user.status }, after: { status }, ip });
    return { id: userId, status };
  });
  forgetSessions();
  return done;
}

export async function resetGuestLink(admin: Admin, userId: string, ip: string) {
  assertRole(admin, ["support"]);
  return prisma.$transaction(async (tx) => {
    const before = await tx.authProvider.findMany({ where: { userId, provider: "guest" } });
    await tx.authProvider.deleteMany({ where: { userId, provider: "guest" } });
    await audit(tx, { actorId: admin.id, action: "RESET_GUEST_LINK", targetType: "user", targetId: userId, before, after: { guest: false }, ip });
    return { reset: true };
  });
}

export async function userReports(id: string) {
  const rows = await prisma.report.findMany({ where: { targetUserId: id }, orderBy: { createdAt: "desc" }, take: 50 });
  return { data: rows };
}

export async function adjustCoins(admin: Admin, userId: string, amount: number, reason: string, key: string, ip: string) {
  assertRole(admin, ["finance"]);
  if (!reason.trim()) throw new ApiError("VALIDATION_FAILED", "A reason is required");
  if (!Number.isInteger(amount) || amount === 0) throw new ApiError("VALIDATION_FAILED", "Amount must be a non-zero integer");
  return prisma.$transaction(async (tx) => {
    const result = await postLedger(tx, {
      userId,
      amount: BigInt(amount),
      reason: "ADMIN_ADJUST",
      refType: "admin",
      refId: admin.id,
      idempotencyKey: `admin:${key}`,
    });
    await audit(tx, { actorId: admin.id, action: "COIN_ADJUST", targetType: "user", targetId: userId, before: null, after: { amount, reason, created: result.created }, ip });
    return { balance: coins(result.balance), created: result.created };
  });
}

export async function economyTotals() {
  const [credits, debits, purchases] = await Promise.all([
    prisma.walletLedger.aggregate({ where: { amount: { gt: 0 } }, _sum: { amount: true } }),
    prisma.walletLedger.aggregate({ where: { amount: { lt: 0 } }, _sum: { amount: true } }),
    prisma.purchase.aggregate({ where: { status: "verified" }, _sum: { amountMinor: true, coinsGranted: true } }),
  ]);
  return {
    credits: coins(credits._sum.amount ?? 0n),
    debits: coins(debits._sum.amount ?? 0n),
    net: coins((credits._sum.amount ?? 0n) + (debits._sum.amount ?? 0n)),
    verified_purchase_minor: purchases._sum.amountMinor ?? 0,
    coins_sold: coins(purchases._sum.coinsGranted ?? 0n),
  };
}

export async function exportLedger(from: string | null, to: string | null) {
  const rows = await prisma.walletLedger.findMany({
    where: {
      createdAt: {
        gte: from ? new Date(from) : undefined,
        lte: to ? new Date(to) : undefined,
      },
    },
    orderBy: { createdAt: "asc" },
    take: 5000,
  });
  const header = "id,user_id,amount,reason,ref_type,ref_id,idempotency_key,created_at";
  const lines = rows.map((row) => [row.id, row.userId, row.amount.toString(), row.reason, row.refType, row.refId, row.idempotencyKey, row.createdAt.toISOString()].join(","));
  return `${header}\n${lines.join("\n")}\n`;
}

export async function filteredLedger(cursor: string | null, userId: string | null) {
  const rows = await prisma.walletLedger.findMany({
    where: { ...(userId ? { userId } : {}), ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: 51,
  });
  const page = rows.slice(0, 50);
  return {
    data: page.map((row) => ({ id: row.id, user_id: row.userId, amount: coins(row.amount), reason: row.reason, ref_type: row.refType, ref_id: row.refId, created_at: row.createdAt.toISOString() })),
    next_cursor: rows.length > 50 ? page[page.length - 1].id : null,
  };
}

export async function saveGame(admin: Admin, body: { code?: string; name?: string; min_players?: number; max_players?: number; enabled?: boolean }, ip: string, id?: string) {
  assertRole(admin, []);
  return prisma.$transaction(async (tx) => {
    if (!id) {
      const game = await tx.game.create({
        data: {
          id: uuidv7(),
          code: String(body.code || "").toLowerCase(),
          name: String(body.name || ""),
          minPlayers: body.min_players ?? 2,
          maxPlayers: body.max_players ?? 4,
          rulesJson: { variant: "standard" },
          enabled: body.enabled !== false,
        },
      });
      await audit(tx, { actorId: admin.id, action: "GAME_CREATE", targetType: "game", targetId: game.id, after: game, ip });
      return game;
    }
    const before = await tx.game.findUnique({ where: { id } });
    const game = await tx.game.update({
      where: { id },
      data: { name: body.name, minPlayers: body.min_players, maxPlayers: body.max_players, enabled: body.enabled },
    });
    await audit(tx, { actorId: admin.id, action: "GAME_UPDATE", targetType: "game", targetId: id, before, after: game, ip });
    return game;
  });
}

export async function replaceTables(admin: Admin, gameId: string, tables: { entry_coins: number; player_cap: number }[], ip: string) {
  assertRole(admin, []);
  return prisma.$transaction(async (tx) => {
    const before = await tx.gameTable.findMany({ where: { gameId } });
    await tx.gameTable.deleteMany({ where: { gameId } });
    for (const table of tables) {
      await tx.gameTable.create({
        data: {
          id: uuidv7(),
          gameId,
          entryCoins: table.entry_coins,
          playerCap: table.player_cap,
          payoutRuleJson: { house_share_percent: await cfg<number>("house_share_percent") },
        },
      });
    }
    const after = await tx.gameTable.findMany({ where: { gameId } });
    await audit(tx, { actorId: admin.id, action: "TABLES_REPLACE", targetType: "game", targetId: gameId, before, after, ip });
    return after;
  });
}

export async function createTournament(admin: Admin, body: { entry_coins: number; player_cap: number; starts_at: string; vip_only?: boolean; type?: string }, ip: string) {
  assertRole(admin, []);
  return prisma.$transaction(async (tx) => {
    const row = await tx.tournament.create({
      data: {
        id: uuidv7(),
        type: body.type ?? "sit_and_go",
        status: "open",
        entryCoins: body.entry_coins,
        playerCap: body.player_cap,
        startsAt: new Date(body.starts_at),
        vipOnly: Boolean(body.vip_only),
      },
    });
    await audit(tx, { actorId: admin.id, action: "TOURNAMENT_CREATE", targetType: "tournament", targetId: row.id, after: { entry: row.entryCoins, cap: row.playerCap }, ip });
    return row;
  });
}

export async function patchTournament(admin: Admin, id: string, status: string, ip: string) {
  assertRole(admin, []);
  const allowed = ["draft", "open", "locked", "finished", "cancelled"];
  if (!allowed.includes(status)) throw new ApiError("VALIDATION_FAILED", "Status is not on the tournament path");
  return prisma.$transaction(async (tx) => {
    const before = await tx.tournament.findUnique({ where: { id } });
    if (!before) throw new ApiError("NOT_FOUND", "Tournament not found");
    const row = await tx.tournament.update({ where: { id }, data: { status, locksAt: status === "locked" ? new Date() : before.locksAt } });
    await audit(tx, { actorId: admin.id, action: "TOURNAMENT_STATUS", targetType: "tournament", targetId: id, before: { status: before.status }, after: { status }, ip });
    return row;
  });
}

export async function approveTournament(admin: Admin, id: string, ranking: { user_id: string; rank: number }[] | null, ip: string) {
  assertRole(admin, []);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${id}::uuid FOR UPDATE`;
    const tournament = await tx.tournament.findUnique({ where: { id }, include: { entries: true } });
    if (!tournament) throw new ApiError("NOT_FOUND", "Tournament not found");
    if (tournament.status === "approved") return { approved: true, replay: true };
    if (tournament.status === "cancelled") throw new ApiError("CONFLICT", "Tournament was cancelled");
    const joined = tournament.entries.filter((entry) => entry.status === "joined");
    if (!ranking?.length) throw new ApiError("VALIDATION_FAILED", "A ranking of the results is required");
    const ids = new Set(joined.map((entry) => entry.userId));
    if (ranking.some((row) => !ids.has(row.user_id))) throw new ApiError("VALIDATION_FAILED", "Ranking has a player who is not entered");
    if (new Set(ranking.map((row) => row.rank)).size !== ranking.length || new Set(ranking.map((row) => row.user_id)).size !== ranking.length) {
      throw new ApiError("VALIDATION_FAILED", "Ranks and players must be unique");
    }
    const order = ranking;
    const pool = tournament.prizePoolCoins;
    const splits = [70, 30];
    for (const row of order) {
      const share = row.rank === 1 ? (pool * BigInt(splits[0])) / 100n : row.rank === 2 ? (pool * BigInt(splits[1])) / 100n : 0n;
      await tx.tournamentEntry.updateMany({
        where: { tournamentId: id, userId: row.user_id },
        data: { status: "finished", rank: row.rank, prizeCoins: share },
      });
      if (share > 0n) {
        await postLedger(tx, {
          userId: row.user_id,
          amount: share,
          reason: "TOURNAMENT_PRIZE",
          refType: "tournament",
          refId: id,
          idempotencyKey: `tournament:${id}:prize:${row.user_id}`,
        });
      }
    }
    await tx.tournament.update({ where: { id }, data: { status: "approved", approvedBy: admin.id } });
    await audit(tx, { actorId: admin.id, action: "TOURNAMENT_APPROVE", targetType: "tournament", targetId: id, after: { pool: pool.toString() }, ip });
    return { approved: true, replay: false };
  }, { timeout: 300_000 });
}

export async function cancelTournament(admin: Admin, id: string, ip: string) {
  assertRole(admin, []);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${id}::uuid FOR UPDATE`;
    const tournament = await tx.tournament.findUnique({ where: { id }, include: { entries: true } });
    if (!tournament) throw new ApiError("NOT_FOUND", "Tournament not found");
    if (tournament.status === "approved") throw new ApiError("CONFLICT", "Approved tournaments cannot be cancelled");
    const refund = BigInt(tournament.entryCoins);
    const entered = tournament.entries.filter((row) => row.status === "joined");
    if (refund > 0n) {
      await tx.walletLedger.createMany({
        skipDuplicates: true,
        data: entered.map((entry) => ({ id: uuidv7(), userId: entry.userId, amount: refund, reason: "TOURNAMENT_REFUND", refType: "tournament", refId: id, idempotencyKey: `tournament:${id}:cancel:${entry.userId}` })),
      });
    }
    await tx.tournamentEntry.updateMany({ where: { tournamentId: id, status: "joined" }, data: { status: "refunded" } });
    await tx.tournament.update({ where: { id }, data: { status: "cancelled", prizePoolCoins: 0 } });
    await audit(tx, { actorId: admin.id, action: "TOURNAMENT_CANCEL", targetType: "tournament", targetId: id, ip });
    return { cancelled: true };
  });
}

export async function cmsGet(key: string) {
  const all = await allConfig();
  return all[key];
}

export async function cmsPut(admin: Admin, key: string, value: unknown, ip: string) {
  assertRole(admin, ["content"]);
  return setConfig(key, value, admin.id, ip);
}

export async function listAudit(cursor: string | null, actor: string | null, action: string | null) {
  const rows = await prisma.auditLog.findMany({
    where: { ...(actor ? { actorId: actor } : {}), ...(action ? { action } : {}), ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: 51,
  });
  const page = rows.slice(0, 50);
  return { data: page, next_cursor: rows.length > 50 ? page[page.length - 1].id : null };
}

export async function upsertAdmin(actor: Admin, email: string, role: string, password: string | null, ip: string, id?: string) {
  assertRole(actor, []);
  const roles = ["super_admin", "finance", "support", "content"];
  if (!roles.includes(role)) throw new ApiError("VALIDATION_FAILED", "Unknown role");
  return prisma.$transaction(async (tx) => {
    if (!id) {
      const row = await tx.adminUser.create({
        data: { id: uuidv7(), email: email.toLowerCase(), role, passwordHash: await hashAdminPassword(password || crypto.randomUUID()) },
      });
      await audit(tx, { actorId: actor.id, action: "ADMIN_CREATE", targetType: "admin", targetId: row.id, after: { email: row.email, role }, ip });
      return { id: row.id, email: row.email, role: row.role };
    }
    const before = await tx.adminUser.findUnique({ where: { id } });
    const row = await tx.adminUser.update({
      where: { id },
      data: { role, ...(password ? { passwordHash: await hashAdminPassword(password) } : {}) },
    });
    await audit(tx, { actorId: actor.id, action: "ADMIN_UPDATE", targetType: "admin", targetId: id, before: { role: before?.role }, after: { role }, ip });
    return { id: row.id, email: row.email, role: row.role };
  });
}

export async function sendNotification(admin: Admin, body: { segment?: string; category?: string; title?: string; body?: string; language?: string }, key: string, ip: string) {
  assertRole(admin, ["content"]);
  const segment = body.segment ?? "all";
  const now = new Date();
  let where: Prisma.UserWhereInput = { status: "active" };
  if (segment === "inactive") where = { ...where, createdAt: { lt: new Date(Date.now() - 7 * 86400000) } };
  if (segment === "language" && body.language) where = { ...where, language: body.language };
  const users = await prisma.user.findMany({ where, take: 1000 });
  let vipIds = new Set<string>();
  if (segment === "vip") {
    const members = await prisma.membership.findMany({ where: { planId: { startsWith: "vip" }, endsAt: { gt: now } } });
    vipIds = new Set(members.map((row) => row.userId));
  }
  const targets = users.filter((user) => (segment === "vip" ? vipIds.has(user.id) : true));
  await prisma.notification.createMany({
    data: targets.map((user) => ({
      id: uuidv7(),
      userId: user.id,
      category: body.category ?? "marketing",
      title: body.title ?? "Ludo",
      body: body.body ?? "",
      status: "stored",
    })),
  });
  await prisma.$transaction((tx) =>
    audit(tx, { actorId: admin.id, action: "NOTIFICATION_SEND", targetType: "segment", targetId: key, after: { segment, count: targets.length }, ip }),
  );
  return { stored: targets.length };
}

export async function patchReport(admin: Admin, id: string, status: string, ip: string) {
  assertRole(admin, ["support"]);
  if (!["open", "reviewed", "actioned"].includes(status)) throw new ApiError("VALIDATION_FAILED", "Unknown report status");
  return prisma.$transaction(async (tx) => {
    const before = await tx.report.findUnique({ where: { id } });
    const row = await tx.report.update({ where: { id }, data: { status } });
    await audit(tx, { actorId: admin.id, action: "REPORT_STATUS", targetType: "report", targetId: id, before: { status: before?.status }, after: { status }, ip });
    return row;
  });
}

export async function flagReferral(admin: Admin, id: string, ip: string) {
  assertRole(admin, ["support"]);
  return prisma.$transaction(async (tx) => {
    const row = await tx.referral.update({ where: { id }, data: { fraudFlag: true, status: "blocked" } });
    await audit(tx, { actorId: admin.id, action: "REFERRAL_FLAG", targetType: "referral", targetId: id, after: { fraud: true }, ip });
    return row;
  });
}

export async function resetBoard(admin: Admin, scope: string, ip: string) {
  assertRole(admin, []);
  const current = await cfg<{ daily: string | null; weekly: string | null; all_time: string | null }>("leaderboard_reset");
  const next = { ...current, [scope]: new Date().toISOString() };
  await setConfig("leaderboard_reset", next, admin.id, ip);
  return { scope, reset_at: next[scope as "daily"] };
}

export async function removeFromBoard(admin: Admin, userId: string, ip: string) {
  assertRole(admin, []);
  const banned = await cfg<string[]>("leaderboard_banned");
  const next = [...new Set([...banned, userId])];
  await setConfig("leaderboard_banned", next, admin.id, ip);
  return { removed: userId };
}

export async function adminLeaderboard() {
  return leaderboard("00000000-0000-0000-0000-000000000000", "all_time", "ludo");
}

export { clearConfigCache };
