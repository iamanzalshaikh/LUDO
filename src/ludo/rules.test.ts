import { describe, expect, it } from "vitest";
import { YARDS, tokenXY } from "./board";
import { applyRoll, applyTokenMove, createMatchState, legalTokenIds } from "./rules";

const now = new Date("2026-12-18T12:00:00Z");

function fresh() {
  return createMatchState(
    [
      { userId: "a", displayName: "Asha" },
      { userId: "b", displayName: "Dev" },
    ],
    now,
    20,
  );
}

describe("ludo rules", () => {
  it("keeps a token in the yard until a six", () => {
    const state = fresh();
    const stayed = applyRoll(state, 4, now, 20);
    expect(stayed.phase).toBe("roll");
    expect(stayed.turnSeat).toBe(1);
    expect(stayed.tokens.every((t) => t.pos === -1)).toBe(true);
    const opened = applyRoll(state, 6, now, 20);
    expect(opened.phase).toBe("move");
    expect(legalTokenIds(opened, 0, 6)).toHaveLength(4);
    const moved = applyTokenMove(opened, "0-0", now, 20);
    expect(moved.state.tokens.find((t) => t.id === "0-0")?.pos).toBe(0);
    expect(moved.state.phase).toBe("roll");
    expect(moved.state.turnSeat).toBe(0);
  });

  it("sends an opponent home on a capture and refuses an overshoot", () => {
    const state = fresh();
    const mine = state.tokens.find((t) => t.id === "0-0")!;
    const theirs = state.tokens.find((t) => t.id === "1-0")!;
    mine.pos = 10;
    theirs.pos = 50;
    state.phase = "move";
    state.roll = 1;
    const captured = applyTokenMove(state, "0-0", now, 20);
    expect(captured.captured).toBe(true);
    expect(captured.state.tokens.find((t) => t.id === "1-0")?.pos).toBe(-1);

    const blocked = fresh();
    blocked.tokens.find((t) => t.id === "0-0")!.pos = 55;
    blocked.phase = "move";
    blocked.roll = 4;
    expect(() => applyTokenMove(blocked, "0-0", now, 20)).toThrow("ILLEGAL_MOVE");
    blocked.roll = 1;
    const done = applyTokenMove(blocked, "0-0", now, 20);
    expect(done.state.tokens.find((t) => t.id === "0-0")?.pos).toBe(56);
  });

  it("ends the match when four tokens reach home", () => {
    const state = fresh();
    for (const token of state.tokens.filter((t) => t.seat === 0)) token.pos = 56;
    state.tokens.find((t) => t.id === "0-0")!.pos = 55;
    state.phase = "move";
    state.roll = 1;
    const ended = applyTokenMove(state, "0-0", now, 20);
    expect(ended.finished).toBe(true);
    expect(ended.state.ranks[0]).toMatchObject({ userId: "a", rank: 1 });
    expect(ended.state.ranks[1].rank).toBe(2);
  });
});

describe("board layout", () => {
  it("centres the yard spots in each yard", () => {
    [[0, 0], [0, 9], [9, 9], [9, 0]].forEach(([x, y], seat) => {
      const mean = (axis: 0 | 1) => YARDS[seat].reduce((sum, spot) => sum + spot[axis], 0) / 4 + 0.5;
      expect(mean(0)).toBeCloseTo(x + 3);
      expect(mean(1)).toBeCloseTo(y + 3);
    });
  });

  it("puts finished pawns in their own colour's triangle", () => {
    const side = (seat: number) => {
      const { x, y } = tokenXY(seat, 0, 56);
      const dx = x + 0.5 - 7.5;
      const dy = y + 0.5 - 7.5;
      return Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? "top" : "bottom") : dx < 0 ? "left" : "right";
    };
    expect([0, 1, 2, 3].map(side)).toEqual(["top", "left", "bottom", "right"]);
  });
});
