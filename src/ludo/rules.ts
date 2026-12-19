import { SAFE_CELLS, globalCell } from "./board";

export const HOME_DONE = 56;

export type Token = { id: string; seat: number; index: number; pos: number };

export type SeatPlayer = {
  seat: number;
  userId: string;
  displayName: string;
  timeouts: number;
  removed: boolean;
  lastSeq: number;
};

export type LudoState = {
  players: SeatPlayer[];
  tokens: Token[];
  turnSeat: number;
  phase: "roll" | "move" | "ended";
  roll: number | null;
  consecutiveSixes: number;
  deadline: string | null;
  winnerSeat: number | null;
  ranks: { seat: number; userId: string; rank: number }[];
  /** What the latest save did, so every client can animate it (including the other player's dice). */
  last?: { seat: number; kind: "roll" | "move" | "auto" | "removed"; roll: number | null; captured?: boolean };
};

export type MoveResult = {
  state: LudoState;
  captured: boolean;
  finished: boolean;
};

function clone(state: LudoState): LudoState {
  return structuredClone(state);
}

export function createMatchState(players: { userId: string; displayName: string }[], now: Date, turnSeconds: number): LudoState {
  const tokens: Token[] = [];
  const seats: SeatPlayer[] = players.map((p, seat) => {
    for (let index = 0; index < 4; index++) {
      tokens.push({ id: `${seat}-${index}`, seat, index, pos: -1 });
    }
    return { seat, userId: p.userId, displayName: p.displayName, timeouts: 0, removed: false, lastSeq: 0 };
  });
  return {
    players: seats,
    tokens,
    turnSeat: 0,
    phase: "roll",
    roll: null,
    consecutiveSixes: 0,
    deadline: new Date(now.getTime() + turnSeconds * 1000).toISOString(),
    winnerSeat: null,
    ranks: [],
  };
}

function activeSeats(state: LudoState): number[] {
  return state.players.filter((p) => !p.removed && !allHome(state, p.seat)).map((p) => p.seat);
}

function allHome(state: LudoState, seat: number): boolean {
  return state.tokens.filter((t) => t.seat === seat).every((t) => t.pos === HOME_DONE);
}

function nextSeat(state: LudoState, from: number): number {
  const order = state.players.map((p) => p.seat);
  const start = order.indexOf(from);
  for (let step = 1; step <= order.length; step++) {
    const seat = order[(start + step) % order.length];
    const player = state.players.find((p) => p.seat === seat)!;
    if (!player.removed && !allHome(state, seat)) return seat;
  }
  return from;
}

function passTurn(state: LudoState, now: Date, turnSeconds: number) {
  state.turnSeat = nextSeat(state, state.turnSeat);
  state.phase = "roll";
  state.roll = null;
  state.consecutiveSixes = 0;
  state.deadline = new Date(now.getTime() + turnSeconds * 1000).toISOString();
}

export function legalTokenIds(state: LudoState, seat: number, roll: number): string[] {
  const ids: string[] = [];
  for (const token of state.tokens.filter((t) => t.seat === seat)) {
    if (canMove(state, token, roll)) ids.push(token.id);
  }
  return ids;
}

function canMove(state: LudoState, token: Token, roll: number): boolean {
  if (token.pos === HOME_DONE) return false;
  if (token.pos < 0) return roll === 6;
  const next = token.pos + roll;
  if (next > HOME_DONE) return false;
  return true;
}

function applyMove(state: LudoState, token: Token, roll: number): boolean {
  if (token.pos < 0) {
    token.pos = 0;
    return false;
  }
  token.pos += roll;
  if (token.pos === HOME_DONE || token.pos > 50) return false;
  const cell = globalCell(token.seat, token.pos);
  if (cell == null || SAFE_CELLS.has(cell)) return false;
  let captured = false;
  for (const other of state.tokens) {
    if (other.seat === token.seat || other.pos < 0 || other.pos > 50) continue;
    if (globalCell(other.seat, other.pos) === cell) {
      other.pos = -1;
      captured = true;
    }
  }
  return captured;
}

function maybeEnd(state: LudoState): boolean {
  const playing = state.players.filter((p) => !p.removed);
  const finished = playing.find((p) => allHome(state, p.seat));
  const stillIn = playing.filter((p) => !allHome(state, p.seat));
  if (!finished && stillIn.length > 1) return false;
  const winner = finished ?? stillIn[0];
  if (!winner) return false;
  state.phase = "ended";
  state.roll = null;
  state.deadline = null;
  state.winnerSeat = winner.seat;
  const scored = state.players.map((p) => {
    const tokens = state.tokens.filter((t) => t.seat === p.seat);
    const home = tokens.filter((t) => t.pos === HOME_DONE).length;
    const progress = Math.max(...tokens.map((t) => t.pos));
    return { seat: p.seat, userId: p.userId, home, progress, removed: p.removed };
  });
  scored.sort((a, b) => {
    if (a.seat === winner.seat) return -1;
    if (b.seat === winner.seat) return 1;
    if (a.removed !== b.removed) return a.removed ? 1 : -1;
    if (a.home !== b.home) return b.home - a.home;
    return b.progress - a.progress;
  });
  state.ranks = scored.map((row, index) => ({ seat: row.seat, userId: row.userId, rank: index + 1 }));
  return true;
}

export function applyRoll(state: LudoState, roll: number, now: Date, turnSeconds: number): LudoState {
  if (state.phase !== "roll") throw new Error("NOT_YOUR_ROLL");
  const next = clone(state);
  if (roll === 6) next.consecutiveSixes += 1;
  else next.consecutiveSixes = 0;
  if (next.consecutiveSixes >= 3) {
    passTurn(next, now, turnSeconds);
    return next;
  }
  const moves = legalTokenIds(next, next.turnSeat, roll);
  if (moves.length === 0) {
    passTurn(next, now, turnSeconds);
    return next;
  }
  next.roll = roll;
  next.phase = "move";
  next.deadline = new Date(now.getTime() + turnSeconds * 1000).toISOString();
  return next;
}

export function applyTokenMove(state: LudoState, tokenId: string, now: Date, turnSeconds: number): MoveResult {
  if (state.phase !== "move" || state.roll == null) throw new Error("NOT_YOUR_MOVE");
  const roll = state.roll;
  const next = clone(state);
  const token = next.tokens.find((t) => t.id === tokenId);
  if (!token || token.seat !== next.turnSeat || !canMove(next, token, roll)) throw new Error("ILLEGAL_MOVE");
  const captured = applyMove(next, token, roll);
  const finished = maybeEnd(next);
  if (!finished) {
    if (next.roll === 6 || captured) {
      next.phase = "roll";
      next.roll = null;
      next.deadline = new Date(now.getTime() + turnSeconds * 1000).toISOString();
    } else {
      passTurn(next, now, turnSeconds);
    }
  }
  return { state: next, captured, finished };
}

export function autoStep(state: LudoState, roll: number, now: Date, turnSeconds: number): { state: LudoState; kind: "roll" | "move"; tokenId?: string; finished: boolean } {
  if (state.phase === "roll") {
    const after = applyRoll(state, roll, now, turnSeconds);
    return { state: after, kind: "roll", finished: after.phase === "ended" };
  }
  const tokenId = legalTokenIds(state, state.turnSeat, state.roll ?? roll)[0];
  if (!tokenId) {
    const next = clone(state);
    passTurn(next, now, turnSeconds);
    return { state: next, kind: "move", finished: false };
  }
  const moved = applyTokenMove(state, tokenId, now, turnSeconds);
  return { state: moved.state, kind: "move", tokenId, finished: moved.finished };
}

export function eliminateAndPass(state: LudoState, now: Date, turnSeconds: number): LudoState {
  const next = clone(state);
  const current = next.players.find((p) => p.seat === next.turnSeat);
  if (current) current.removed = true;
  if (maybeEnd(next)) return next;
  passTurn(next, now, turnSeconds);
  return next;
}

export function progressScore(state: LudoState, seat: number): number {
  return state.tokens.filter((t) => t.seat === seat).reduce((sum, t) => sum + Math.max(0, t.pos), 0);
}
