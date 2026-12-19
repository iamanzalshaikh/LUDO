import { randomInt } from "crypto";
import { matchChanged } from "./live";
import { cfg } from "./config";
import { ApiError, coins, prisma, rateLimit, uuidv7 } from "./core";
import { legalTokenIds, eliminateAndPass, applyRoll, applyTokenMove, autoStep, createMatchState, type LudoState } from "@/ludo/rules";
import { balanceOf, postLedger } from "./wallet";

const shared = globalThis as unknown as { matchLocks?: Map<string, Promise<unknown>> };
const locks = (shared.matchLocks ??= new Map<string, Promise<unknown>>());

function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  locks.set(key, run.then(() => undefined, () => undefined));
  return run;
}

function asState(value: unknown): LudoState {
  return value as LudoState;
}

async function turnSeconds() {
  return cfg<number>("turn_timeout_seconds");
}

function view(match: { id: string; status: string; stateVersion: number; stateJson: unknown; settledAt: Date | null }, userId: string) {
  const state = asState(match.stateJson);
  const me = state.players?.find((p) => p.userId === userId);
  return {
    id: match.id,
    status: match.status,
    state_version: match.stateVersion,
    settled_at: match.settledAt?.toISOString() ?? null,
    seat: me?.seat ?? null,
    your_turn: state.phase !== "ended" && me?.seat === state.turnSeat && !me?.removed,
    turn_deadline: state.deadline,
    players: (state.players ?? []).map((p) => ({
      user_id: p.userId,
      display_name: p.displayName,
      seat: p.seat,
      timeouts: p.timeouts,
      removed: p.removed,
      rank: state.ranks.find((r) => r.userId === p.userId)?.rank ?? null,
    })),
    roll: state.roll,
    phase: state.phase,
    turn_seat: state.turnSeat,
    tokens: (state.tokens ?? []).map((t) => ({ id: t.id, seat: t.seat, index: t.index, pos: t.pos })),
    ranks: state.ranks,
    last_seq: me?.lastSeq ?? 0,
    last: state.last ?? null,
    server_now: new Date().toISOString(),
    legal_token_ids: state.phase === "move" && me?.seat === state.turnSeat && state.roll ? legalTokenIds(state, state.turnSeat, state.roll) : [],
  };
}

async function rewardReferral(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], inviteeId: string) {
  const referral = await tx.referral.findUnique({ where: { inviteeId } });
  if (!referral || referral.status !== "pending" || referral.fraudFlag) return;
  const amount = BigInt(await cfg<number>("referral_reward"));
  await postLedger(tx, {
    userId: referral.inviterId,
    amount,
    reason: "REFERRAL",
    refType: "referral",
    refId: referral.id,
    idempotencyKey: `referral:${referral.id}`,
  });
  await tx.referral.update({ where: { id: referral.id }, data: { status: "rewarded", rewardedAt: new Date() } });
}

async function settle(matchId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId}::uuid FOR UPDATE`;
    const match = await tx.match.findUnique({ where: { id: matchId }, include: { players: true } });
    if (!match || match.settledAt) return;
    const state = asState(match.stateJson);
    const house = await cfg<number>("house_share_percent");
    const pot = match.players.reduce((sum, player) => sum + player.entryCoins, 0n);
    const prize = (pot * BigInt(100 - house)) / 100n;
    const winner = state.ranks.find((rank) => rank.rank === 1);
    for (const player of match.players) {
      const rank = state.ranks.find((row) => row.userId === player.userId)?.rank ?? null;
      const payout = winner?.userId === player.userId ? prize : 0n;
      const timeouts = state.players.find((row) => row.userId === player.userId)?.timeouts ?? player.timeouts;
      await tx.matchPlayer.update({
        where: { matchId_userId: { matchId, userId: player.userId } },
        data: { finalRank: rank, payoutCoins: payout, timeouts },
      });
      if (payout > 0n) {
        await postLedger(tx, {
          userId: player.userId,
          amount: payout,
          reason: "MATCH_WIN",
          refType: "match",
          refId: matchId,
          idempotencyKey: `match:${matchId}:win`,
        });
      }
      await rewardReferral(tx, player.userId);
    }
    await tx.match.update({
      where: { id: matchId },
      data: { status: "finished", endedAt: new Date(), settledAt: new Date() },
    });
  });
}

// Writes only if nobody else changed the match since it was read (safe across server instances).
async function saveState(matchId: string, version: number, state: LudoState, type: string, payload: unknown, actor?: string | null) {
  let saved;
  try {
    saved = await prisma.match.update({
      where: { id: matchId, stateVersion: version, status: "running" },
      data: {
        stateJson: state as object,
        stateVersion: version + 1,
        events: { create: { seq: version + 1, type, actorUserId: actor ?? null, payloadJson: payload as object } },
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2025") throw error;
    throw new ApiError("CONFLICT", "The match moved on, try again");
  }
  if (state.phase === "ended") {
    await settle(matchId);
    saved = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
  }
  matchChanged(matchId);
  return saved;
}

async function catchUp(matchId: string) {
  let match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match || match.status !== "running") return match;
  let state = asState(match.stateJson);
  if (state.phase === "ended") {
    await settle(matchId);
    return prisma.match.findUnique({ where: { id: matchId } });
  }
  if (!state.deadline || new Date(state.deadline).getTime() >= Date.now()) return match;
  const seat = state.players.find((p) => p.seat === state.turnSeat);
  if (!seat) return match;
  const seconds = await turnSeconds();
  const limit = await cfg<number>("timeouts_before_remove");
  const now = new Date();
  seat.timeouts += 1;
  const timeouts = seat.timeouts;
  if (timeouts >= limit) {
    state = eliminateAndPass(state, now, seconds);
    state.last = { seat: seat.seat, kind: "removed", roll: null };
  } else {
    // One timeout plays the whole turn: roll, then move.
    const turn = state.turnSeat;
    const rolled = state.phase === "roll" ? randomInt(1, 7) : state.roll!;
    if (state.phase === "roll") state = autoStep(state, rolled, now, seconds).state;
    if (state.phase === "move" && state.turnSeat === turn) state = autoStep(state, state.roll!, now, seconds).state;
    state.last = { seat: turn, kind: "auto", roll: rolled };
  }
  try {
    match = await saveState(matchId, match.stateVersion, state, "auto", { timeouts }, seat.userId);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "CONFLICT") throw error;
    match = await prisma.match.findUnique({ where: { id: matchId } });
  }
  return match;
}

/** Games are addressed by code or id; Postgres rejects a non-UUID compared with the id column. */
function byCodeOrId(value: string) {
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  return isId ? { id: value } : { code: value };
}

async function loadGame(gameCode: string) {
  const game = await prisma.game.findFirst({ where: { ...byCodeOrId(gameCode), enabled: true } });
  if (!game) throw new ApiError("NOT_FOUND", "Game not found");
  return game;
}

export async function listGames() {
  const games = await prisma.game.findMany({ where: { enabled: true }, orderBy: { name: "asc" } });
  return games.map((game) => ({
    id: game.id,
    code: game.code,
    name: game.name,
    min_players: game.minPlayers,
    max_players: game.maxPlayers,
    enabled: game.enabled,
  }));
}

export async function listTables(userId: string, gameId: string) {
  const game = await loadGame(gameId);
  const tables = await prisma.gameTable.findMany({ where: { gameId: game.id, enabled: true }, orderBy: { entryCoins: "asc" } });
  const balance = await balanceOf(prisma, userId);
  return {
    game: { id: game.id, code: game.code, name: game.name },
    data: tables.map((table) => ({
      id: table.id,
      entry_coins: table.entryCoins,
      player_cap: table.playerCap,
      affordable: balance >= BigInt(table.entryCoins),
    })),
  };
}

async function activeMatch(userId: string) {
  return prisma.match.findFirst({
    where: { status: "running", players: { some: { userId } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function currentTicket(userId: string) {
  const match = await activeMatch(userId);
  if (match) {
    const fresh = (await withLock(match.id, () => catchUp(match.id))) ?? match;
    return { status: "matched", match: view(fresh, userId) };
  }
  const queued = await prisma.queueEntry.findFirst({ where: { userId } });
  if (!queued) return { status: "idle" };
  const timeout = await cfg<number>("queue_timeout_seconds");
  if (Date.now() - queued.createdAt.getTime() > timeout * 1000) {
    await prisma.queueEntry.deleteMany({ where: { id: queued.id } });
    return { status: "idle", reason: "NO_OPPONENT" };
  }
  await prisma.queueEntry.updateMany({ where: { id: queued.id }, data: { seenAt: new Date() } });
  return tryMatch(userId, queued.tableId);
}

async function tryMatch(userId: string, tableId: string): Promise<
  | { status: "matched"; match: ReturnType<typeof view> }
  | { status: "queued"; table_id: string; queue_size: number; needed: number; entry_coins: number }
> {
  const table = await prisma.gameTable.findUnique({ where: { id: tableId }, include: { game: true } });
  if (!table) throw new ApiError("NOT_FOUND", "Table not found");
  const seating = formMatches(tableId);
  seating.catch(() => undefined);
  await Promise.race([seating, new Promise((resolve) => setTimeout(resolve, 2500))]);
  const match = await activeMatch(userId);
  if (match) return { status: "matched", match: view(match, userId) };
  const queue_size = await prisma.queueEntry.count({ where: { tableId, seenAt: { gt: new Date(Date.now() - SEEN_MS) } } });
  return { status: "queued", table_id: tableId, queue_size, needed: table.game.minPlayers, entry_coins: table.entryCoins };
}

/** How long a queued player stays eligible after their last check-in. */
const SEEN_MS = 12_000;
const forming = new Map<string, Promise<void>>();

/** One matchmaker per table at a time; callers that arrive meanwhile share its result. */
function formMatches(tableId: string) {
  let running = forming.get(tableId);
  if (!running) {
    running = seatQueue(tableId).finally(() => forming.delete(tableId));
    forming.set(tableId, running);
  }
  return running;
}

async function seatQueue(tableId: string) {
  const table = await prisma.gameTable.findUnique({ where: { id: tableId }, include: { game: true } });
  if (!table) return;
  // Only players who are still polling can be seated.
  const queued = await prisma.queueEntry.findMany({
    where: { tableId, seenAt: { gt: new Date(Date.now() - SEEN_MS) } },
    orderBy: { createdAt: "asc" },
  });
  const gather = (await cfg<number>("match_gather_seconds")) * 1000;
  const groups: string[][] = [];
  for (let i = 0; i < queued.length; i += table.playerCap) {
    const group = queued.slice(i, i + table.playerCap);
    const full = group.length === table.playerCap;
    const waited = Date.now() - group[0].createdAt.getTime() >= gather;
    if (full || (group.length >= table.game.minPlayers && waited)) groups.push(group.map((row) => row.userId));
  }
  // A few at a time, so matchmaking leaves connections free for games in progress.
  for (let i = 0; i < groups.length; i += 8) {
    await Promise.all(groups.slice(i, i + 8).map((ids) => seatGroup(tableId, table.entryCoins, ids)));
  }
}

async function seatGroup(tableId: string, entryCoins: number, ids: string[]) {
  try {
    await openMatch(tableId, ids);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Someone can no longer pay or play: drop only them, the rest are seated on the next pass.
    for (const id of ids) {
      const user = await prisma.user.findUnique({ where: { id } });
      if (user?.status !== "active" || (await balanceOf(prisma, id)) < BigInt(entryCoins)) await prisma.queueEntry.deleteMany({ where: { userId: id } });
    }
  }
}

/** Takes every player's entry fee in a handful of queries rather than several per player. */
async function debitEntries(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], userIds: string[], fee: bigint, matchId: string) {
  if (fee <= 0n) return;
  // Locked in a fixed order, so two matches can never wait on each other.
  await tx.$queryRaw`SELECT user_id FROM wallets WHERE user_id = ANY(${userIds}::uuid[]) ORDER BY user_id FOR UPDATE`;
  const people = await tx.user.findMany({ where: { id: { in: userIds } } });
  if (people.length !== userIds.length || people.some((user) => user.status !== "active")) throw new ApiError("FORBIDDEN", "A player cannot join right now");
  const sums = await tx.walletLedger.groupBy({ by: ["userId"], where: { userId: { in: userIds } }, _sum: { amount: true } });
  const balances = new Map(sums.map((row) => [row.userId, row._sum.amount ?? 0n]));
  if (userIds.some((id) => (balances.get(id) ?? 0n) < fee)) throw new ApiError("INSUFFICIENT_COINS", "Not enough coins");
  await tx.walletLedger.createMany({
    data: userIds.map((userId) => ({ id: uuidv7(), userId, amount: -fee, reason: "MATCH_ENTRY", refType: "match", refId: matchId, idempotencyKey: `match:${matchId}:entry:${userId}` })),
  });
}

async function openMatch(tableId: string, userIds: string[]) {
  const table = await prisma.gameTable.findUnique({ where: { id: tableId }, include: { game: true } });
  if (!table || !table.enabled) throw new ApiError("NOT_FOUND", "Table not found");
  const users = await prisma.user.findMany({ where: { id: { in: userIds } } });
  const order = [...users];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const seconds = await turnSeconds();
  const state = createMatchState(order.map((u) => ({ userId: u.id, displayName: u.displayName })), new Date(), seconds);
  const matchId = uuidv7();
  await prisma.$transaction(async (tx) => {
    // Claiming the queue rows first means a player can never be seated twice.
    const claimed = await tx.queueEntry.deleteMany({ where: { userId: { in: userIds }, tableId } });
    if (claimed.count !== userIds.length) throw new ApiError("CONFLICT", "A player left the queue");
    await debitEntries(tx, userIds, BigInt(table.entryCoins), matchId);
    await tx.match.create({
      data: {
        id: matchId,
        gameId: table.gameId,
        gameTableId: table.id,
        status: "running",
        stateVersion: 1,
        stateJson: state as object,
        startedAt: new Date(),
        players: {
          create: order.map((user) => ({
            userId: user.id,
            seat: state.players.find((p) => p.userId === user.id)!.seat,
            entryCoins: BigInt(table.entryCoins),
          })),
        },
        events: { create: [{ seq: 1, type: "match_start", payloadJson: { seats: state.players.map((p) => p.userId) } }] },
      },
    });
  });
}

export async function joinQueue(userId: string, gameCode: string, tableId: string) {
  const existing = await activeMatch(userId);
  if (existing) return { status: "matched", match: view((await catchUp(existing.id)) ?? existing, userId) };
  const game = await loadGame(gameCode);
  const table = await prisma.gameTable.findFirst({ where: { id: tableId, gameId: game.id, enabled: true } });
  if (!table) throw new ApiError("NOT_FOUND", "Table not found");
  const balance = await balanceOf(prisma, userId);
  if (balance < BigInt(table.entryCoins)) throw new ApiError("INSUFFICIENT_COINS", "Not enough coins for this table");
  await prisma.queueEntry.upsert({
    where: { userId_gameId: { userId, gameId: game.id } },
    create: { id: uuidv7(), userId, gameId: game.id, tableId: table.id },
    update: { tableId: table.id, createdAt: new Date(), seenAt: new Date() },
  });
  return tryMatch(userId, table.id);
}

export async function leaveQueue(userId: string, matchId?: string) {
  if (matchId) {
    const match = await prisma.match.findUnique({ where: { id: matchId }, include: { players: true } });
    if (match && match.players.some((p) => p.userId === userId) && match.status === "running") {
      throw new ApiError("CONFLICT", "The match has already started");
    }
    if (match && match.status === "queued") {
      await refundMatch(match.id);
      return { status: "cancelled" };
    }
  }
  await prisma.queueEntry.deleteMany({ where: { userId } });
  return { status: "left" };
}

async function refundMatch(matchId: string) {
  await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId }, include: { players: true } });
    if (!match || match.status === "cancelled" || match.settledAt) return;
    for (const player of match.players) {
      if (player.entryCoins > 0n) {
        await postLedger(tx, {
          userId: player.userId,
          amount: player.entryCoins,
          reason: "MATCH_REFUND",
          refType: "match",
          refId: matchId,
          idempotencyKey: `match:${matchId}:refund:${player.userId}`,
        });
      }
    }
    await tx.match.update({ where: { id: matchId }, data: { status: "cancelled", endedAt: new Date(), settledAt: new Date() } });
  });
}

/** Reads a match once, playing out an expired timer. Shared by everyone who is looking at it. */
export async function loadSnapshot(matchId: string) {
  const include = { players: { include: { user: true } } } as const;
  let match = await prisma.match.findUnique({ where: { id: matchId }, include });
  if (!match) throw new ApiError("NOT_FOUND", "Match not found");
  const state = asState(match.stateJson);
  const due = state.phase === "ended" ? !match.settledAt : Boolean(state.deadline) && new Date(state.deadline!).getTime() < Date.now();
  if (match.status === "running" && due) {
    await withLock(matchId, () => catchUp(matchId));
    match = await prisma.match.findUniqueOrThrow({ where: { id: matchId }, include });
  }
  return match;
}

export async function presentMatch(match: Awaited<ReturnType<typeof loadSnapshot>>, userId: string) {
  if (!match.players.some((p) => p.userId === userId)) throw new ApiError("NOT_FOUND", "Match not found");
  return {
    ...view(match, userId),
    turn_seconds: await turnSeconds(),
    results: match.players.map((p) => ({
      user_id: p.userId,
      display_name: p.user.displayName,
      seat: p.seat,
      final_rank: p.finalRank,
      entry_coins: coins(p.entryCoins),
      payout_coins: coins(p.payoutCoins),
      timeouts: p.timeouts,
    })),
  };
}

export async function getMatch(userId: string, matchId: string) {
  return presentMatch(await loadSnapshot(matchId), userId);
}

export async function matchHistory(userId: string, cursor: string | null, limit: number) {
  const take = Math.min(Math.max(limit, 1), 100);
  const rows = await prisma.match.findMany({
    where: { players: { some: { userId } }, status: { in: ["finished", "cancelled"] }, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: take + 1,
    include: { players: true },
  });
  const page = rows.slice(0, take);
  return {
    data: page.map((match) => {
      const mine = match.players.find((p) => p.userId === userId);
      return {
        id: match.id,
        status: match.status,
        ended_at: match.endedAt?.toISOString() ?? null,
        final_rank: mine?.finalRank ?? null,
        entry_coins: coins(mine?.entryCoins ?? 0),
        payout_coins: coins(mine?.payoutCoins ?? 0),
      };
    }),
    next_cursor: rows.length > take ? page[page.length - 1].id : null,
  };
}

export async function playInput(userId: string, matchId: string, action: "roll" | "move", tokenId: string | null, clientSeq: number, ip: string) {
  const limits = await cfg<{ game_input_per_minute: number }>("rate_limit");
  rateLimit(`input:${userId}:${ip}`, limits.game_input_per_minute);
  return withLock(matchId, async () => {
    const match = await catchUp(matchId);
    if (!match) throw new ApiError("NOT_FOUND", "Match not found");
    const state = asState(match.stateJson);
    const me = state.players.find((p) => p.userId === userId);
    if (!me) throw new ApiError("NOT_FOUND", "Match not found");
    if (match.status !== "running" || state.phase === "ended") {
      return { accepted: true, match: view(match, userId) };
    }
    if (clientSeq <= me.lastSeq) return { accepted: true, duplicate: true, match: view(match, userId) };
    if (clientSeq !== me.lastSeq + 1) {
      return { accepted: false, reason: "OUT_OF_ORDER", match: view(match, userId) };
    }
    if (me.removed || me.seat !== state.turnSeat) {
      return { accepted: false, reason: "NOT_YOUR_TURN", match: view(match, userId) };
    }
    const seconds = await turnSeconds();
    const now = new Date();
    try {
      let next = state;
      let finished = false;
      if (action === "roll") {
        if (state.phase !== "roll") return { accepted: false, reason: "NOT_YOUR_ROLL", match: view(match, userId) };
        const roll = randomInt(1, 7);
        next = applyRoll(state, roll, now, seconds);
        next.last = { seat: me.seat, kind: "roll", roll };
        next.players.find((p) => p.userId === userId)!.lastSeq = clientSeq;
        const saved = await saveState(matchId, match.stateVersion, next, "roll", { roll, client_seq: clientSeq }, userId);
        return { accepted: true, roll, match: view(saved, userId) };
      }
      if (!tokenId) return { accepted: false, reason: "TOKEN_REQUIRED", match: view(match, userId) };
      const moved = applyTokenMove(state, tokenId, now, seconds);
      next = moved.state;
      finished = moved.finished;
      next.last = { seat: me.seat, kind: "move", roll: state.roll, captured: moved.captured };
      next.players.find((p) => p.userId === userId)!.lastSeq = clientSeq;
      const saved = await saveState(matchId, match.stateVersion, next, "move", { token_id: tokenId, client_seq: clientSeq, captured: moved.captured }, userId);
      return { accepted: true, finished, match: view(saved, userId) };
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "ILLEGAL_MOVE") throw error;
      return { accepted: false, reason: "ILLEGAL_MOVE", match: view(match, userId) };
    }
  });
}

export async function leaderboard(userId: string, scope: string, gameCode: string | null) {
  const game = gameCode ? await prisma.game.findFirst({ where: byCodeOrId(gameCode) }) : await prisma.game.findFirst({ where: { code: "ludo" } });
  const resets = await cfg<{ daily: string | null; weekly: string | null; all_time: string | null }>("leaderboard_reset");
  const banned = new Set(await cfg<string[]>("leaderboard_banned"));
  const now = new Date();
  let since = new Date(0);
  if (scope === "daily") since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (scope === "weekly") {
    const day = now.getUTCDay() || 7;
    since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day + 1));
  }
  const resetAt = scope === "daily" ? resets.daily : scope === "weekly" ? resets.weekly : resets.all_time;
  if (resetAt && new Date(resetAt) > since) since = new Date(resetAt);
  const rows = await prisma.matchPlayer.findMany({
    where: {
      match: { status: "finished", endedAt: { gte: since }, ...(game ? { gameId: game.id } : {}) },
      payoutCoins: { gt: 0 },
    },
    include: { user: true },
  });
  const totals = new Map<string, { user_id: string; display_name: string; player_code: string; coins: number }>();
  for (const row of rows) {
    if (banned.has(row.userId)) continue;
    const prev = totals.get(row.userId) ?? { user_id: row.userId, display_name: row.user.displayName, player_code: row.user.playerCode, coins: 0 };
    prev.coins += coins(row.payoutCoins);
    totals.set(row.userId, prev);
  }
  const ranked = [...totals.values()].sort((a, b) => b.coins - a.coins);
  const board = ranked.slice(0, 100).map((row, index) => ({ rank: index + 1, ...row }));
  const mineIndex = ranked.findIndex((row) => row.user_id === userId);
  const me = mineIndex >= 0 ? { rank: mineIndex + 1, ...ranked[mineIndex] } : null;
  return { scope, game: game?.code ?? null, data: board, me };
}

export { refundMatch };
