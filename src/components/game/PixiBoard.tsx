"use client";

import { Application, Container, Graphics, Text, type Ticker } from "pixi.js";
import { useEffect, useRef } from "react";
import { HOME, PATH, SAFE_CELLS, START_INDEX, YARDS, tokenXY } from "@/ludo/board";
import { play, type Sound } from "../../app/lib/sound";
import { SEAT_HEX } from "./colors";

export type BoardToken = { id: string; seat: number; index: number; pos: number };

const CELL = 40;
const SIZE = CELL * 15;
const YARD_CORNERS = [[0, 0], [0, 9], [9, 9], [9, 0]];
const DONE = 56;

type Point = { x: number; y: number };
/** One leg of a pawn's journey: where to, how long, how high it arcs and whether it spins. */
type Leg = Point & { ms: number; lift: number; spin?: boolean; wait?: number; burst?: boolean; sound?: Sound };
type Piece = { node: Container; art: Graphics; ring: Graphics; pos: number; seat: number; queue: Leg[]; from: Point; t: number; squash: number };
type Spark = { g: Graphics; vx: number; vy: number; life: number };

/** A board point after `turns` quarter turns anticlockwise, then mirrored so pawns travel clockwise. */
function turned(x: number, y: number, turns: number): Point {
  for (let i = 0; i < turns; i++) [x, y] = [y, SIZE - x];
  return { x: SIZE - x, y };
}

/** Turns that put your yard bottom-left: your start square is just right of it and your home column runs straight up. */
const turnsFor = (seat: number | null) => (seat === null ? 0 : (6 - seat) % 4);

const centre = (seat: number, index: number, pos: number, turns: number): Point => {
  const { x, y } = tokenXY(seat, index, pos);
  return turned((x + 0.5) * CELL, (y + 0.5) * CELL, turns);
};

function star(g: Graphics, x: number, y: number, r: number, color: number, alpha = 1) {
  g.star(x, y, 5, r, r * 0.46).fill({ color, alpha });
}

function drawBoard(mySeat: number | null) {
  const turns = turnsFor(mySeat);
  const g = new Graphics();
  // Stars, arrows and labels sit on top, unrotated, so they stay upright.
  const marks = new Graphics();
  g.roundRect(0, 0, SIZE, SIZE, 22).fill(0xf4eee1);
  YARD_CORNERS.forEach(([cx, cy], seat) => {
    const x = cx * CELL;
    const y = cy * CELL;
    g.roundRect(x + 4, y + 4, CELL * 6 - 8, CELL * 6 - 8, 22).fill(SEAT_HEX[seat].main);
    g.roundRect(x + 4, y + 4, CELL * 6 - 8, CELL * 6 - 8, 22).stroke({ width: 3, color: SEAT_HEX[seat].dark });
    g.roundRect(x + 34, y + 34, CELL * 6 - 68, CELL * 6 - 68, 20).fill(0xfffaf0).stroke({ width: 3, color: SEAT_HEX[seat].dark, alpha: 0.5 });
    for (const [sx, sy] of YARDS[seat]) {
      const px = (sx + 0.5) * CELL;
      const py = (sy + 0.5) * CELL;
      g.circle(px, py, 24).fill({ color: SEAT_HEX[seat].main, alpha: 0.16 }).stroke({ width: 3, color: SEAT_HEX[seat].main, alpha: 0.6 });
    }
  });
  PATH.forEach(([cx, cy], cell) => {
    const start = START_INDEX.findIndex((index) => index === cell);
    g.roundRect(cx * CELL + 1.5, cy * CELL + 1.5, CELL - 3, CELL - 3, 6)
      .fill(start >= 0 ? SEAT_HEX[start].main : 0xfffdf7)
      .stroke({ width: 1.5, color: 0xcbbf9f });
    const here = turned((cx + 0.5) * CELL, (cy + 0.5) * CELL, turns);
    if (start >= 0) {
      // An arrow on each colour's first square, pointing the way its pawns set off.
      const [nx, ny] = PATH[(cell + 1) % PATH.length];
      const next = turned((nx + 0.5) * CELL, (ny + 0.5) * CELL, turns);
      const dx = Math.sign(next.x - here.x);
      const dy = Math.sign(next.y - here.y);
      marks.poly([here.x + dx * 14, here.y + dy * 14, here.x - dx * 9 - dy * 12, here.y - dy * 9 + dx * 12, here.x - dx * 9 + dy * 12, here.y - dy * 9 - dx * 12]).fill(0xffffff);
    } else if (SAFE_CELLS.has(cell)) star(marks, here.x, here.y, 13, 0xb59a5e);
  });
  HOME.forEach((cells, seat) => {
    for (const [cx, cy] of cells.slice(0, 5)) g.roundRect(cx * CELL + 1.5, cy * CELL + 1.5, CELL - 3, CELL - 3, 6).fill(SEAT_HEX[seat].main);
  });
  const a = 6 * CELL;
  const b = 9 * CELL;
  const m = 7.5 * CELL;
  [[a, a, b, a], [a, a, a, b], [a, b, b, b], [b, a, b, b]].forEach(([x1, y1, x2, y2], seat) => {
    g.poly([x1, y1, x2, y2, m, m]).fill(SEAT_HEX[seat].main).stroke({ width: 2, color: 0xf4eee1 });
  });
  g.circle(m, m, 16).fill(0xe8b64c).stroke({ width: 3, color: 0xfff1cc });
  star(marks, m, m, 10, 0xffffff);
  g.pivot.set(SIZE / 2);
  g.position.set(SIZE / 2);
  g.rotation = (-turns * Math.PI) / 2;
  const flipped = new Container();
  flipped.addChild(g);
  flipped.scale.x = -1;
  flipped.x = SIZE;
  const board = new Container();
  board.addChild(flipped, marks);
  if (mySeat !== null) {
    const [cx, cy] = YARD_CORNERS[mySeat];
    const you = new Text({ text: "YOU", style: { fontSize: 26, fontWeight: "900", fill: SEAT_HEX[mySeat].dark } });
    you.anchor.set(0.5);
    you.position.copyFrom(turned((cx + 3) * CELL, (cy + 3) * CELL, turns));
    board.addChild(you);
  }
  return board;
}

/** A pawn drawn from shapes: base, body, head and a highlight. */
function drawPawn(seat: number) {
  const { main, dark, light } = SEAT_HEX[seat];
  const g = new Graphics();
  g.ellipse(0, 10, 15, 6.5).fill(dark);
  g.poly([-12, 10, -5, -7, 5, -7, 12, 10]).fill(main).stroke({ width: 2.5, color: 0xffffff });
  g.circle(0, -11, 10.5).fill(main).stroke({ width: 2.5, color: 0xffffff });
  g.circle(-3.5, -14.5, 3.4).fill({ color: light, alpha: 0.95 });
  return g;
}

type Props = { tokens: BoardToken[]; legal: string[]; turnSeat: number | null; mySeat: number | null; onPick: (id: string) => void };

export default function PixiBoard({ tokens, legal, turnSeat, mySeat, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({ tokens, legal, turnSeat, onPick });
  const sync = useRef<() => void>(() => undefined);
  latest.current = { tokens, legal, turnSeat, onPick };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const app = new Application();
    let disposed = false;
    let ready = false;

    void app
      .init({ width: SIZE, height: SIZE, antialias: true, backgroundAlpha: 0, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true })
      .then(() => {
        if (disposed) return app.destroy(true, { children: true });
        ready = true;
        app.canvas.style.width = "100%";
        app.canvas.style.height = "auto";
        app.canvas.style.display = "block";
        element.appendChild(app.canvas);
        const turns = turnsFor(mySeat);
        app.stage.addChild(drawBoard(mySeat));
        const glow = new Graphics();
        const layer = new Container();
        layer.sortableChildren = true;
        const sparks: Spark[] = [];
        const fx = new Container();
        app.stage.addChild(glow, layer, fx);
        const pieces = new Map<string, Piece>();
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let glowSeat = -1;

        const burst = (at: Point, color: number) => {
          if (still) return;
          for (let i = 0; i < 22; i++) {
            const g = new Graphics();
            if (i % 3 === 0) star(g, 0, 0, 9, 0xffd76a);
            else g.circle(0, 0, 3 + (i % 4)).fill(i % 2 ? color : 0xffffff);
            g.position.set(at.x, at.y);
            fx.addChild(g);
            const angle = (Math.PI * 2 * i) / 22;
            const speed = 0.12 + (i % 5) * 0.035;
            sparks.push({ g, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.08, life: 1 });
          }
        };

        sync.current = () => {
          const stacks = new Map<string, number>();
          const captureDelay = latest.current.tokens.reduce((ms, token) => {
            const piece = pieces.get(token.id);
            return piece && piece.pos >= 0 && token.pos > piece.pos ? (token.pos - piece.pos) * 150 : ms;
          }, 0);

          latest.current.tokens.forEach((token, order) => {
            const base = centre(token.seat, token.index, token.pos, turns);
            // Pieces sharing a square are fanned out so each stays tappable.
            const key = `${base.x},${base.y}`;
            const stacked = stacks.get(key) ?? 0;
            stacks.set(key, stacked + 1);
            const target = { x: base.x + (stacked % 4) * 8, y: base.y - (stacked % 4) * 6 };

            let piece = pieces.get(token.id);
            if (!piece) {
              const node = new Container();
              const shadow = new Graphics().ellipse(0, 15, 15, 6).fill({ color: 0x000000, alpha: 0.28 });
              const ring = new Graphics().circle(0, 4, 22).stroke({ width: 4, color: 0x111111, alpha: 0.85 }).circle(0, 4, 26).stroke({ width: 3.5, color: 0xffd76a });
              const art = drawPawn(token.seat);
              node.addChild(shadow, ring, art);
              node.position.set(target.x, still ? target.y : target.y - 60);
              node.cursor = "pointer";
              node.on("pointertap", () => latest.current.onPick(token.id));
              layer.addChild(node);
              piece = { node, art, ring, pos: token.pos, seat: token.seat, queue: [], from: { x: node.x, y: node.y }, t: 0, squash: 0 };
              // Pawns drop onto the board one after another.
              if (!still) piece.queue.push({ ...target, ms: 320, lift: 0, wait: order * 55 });
              pieces.set(token.id, piece);
            }

            if (piece.pos !== token.pos) {
              if (token.pos < 0) {
                // Captured: wait for the attacker to arrive, then fly home spinning.
                piece.queue = [{ ...target, ms: 620, lift: 130, spin: true, wait: captureDelay, sound: "capture" }];
              } else if (piece.pos < 0) {
                piece.queue = [{ ...target, ms: 380, lift: 60, burst: true, sound: "out" }];
              } else if (token.pos > piece.pos) {
                const from = piece.pos;
                piece.queue = Array.from({ length: token.pos - from }, (_, i) => {
                  const last = i === token.pos - from - 1;
                  return { ...(last ? target : centre(token.seat, token.index, from + i + 1, turns)), ms: 150, lift: 22, burst: last && token.pos === DONE, sound: last && token.pos === DONE ? "home" : "step" };
                });
              } else {
                piece.queue = [{ ...target, ms: 300, lift: 30 }];
              }
              piece.from = { x: piece.node.x, y: piece.node.y };
              piece.t = 0;
              piece.pos = token.pos;
            } else if (!piece.queue.length) {
              piece.node.position.set(target.x, target.y);
            }

            // Finished pawns are smaller, so all four fit in their triangle.
            piece.node.scale.set(token.pos === DONE ? 0.72 : 1);
            const can = latest.current.legal.includes(token.id);
            piece.ring.visible = can;
            piece.node.eventMode = can ? "static" : "none";
            piece.node.hitArea = { contains: (x: number, y: number) => x * x + y * y < 30 * 30 };
            piece.node.zIndex = can ? 2000 + target.y : target.y;
          });
        };

        let clock = 0;
        app.ticker.add((ticker: Ticker) => {
          const dt = ticker.deltaMS;
          clock += dt;

          const seat = latest.current.turnSeat;
          if (seat !== glowSeat) {
            glowSeat = seat ?? -1;
            glow.clear();
            if (seat !== null) {
              const [cx, cy] = YARD_CORNERS[seat];
              const a = turned(cx * CELL, cy * CELL, turns);
              const b = turned((cx + 6) * CELL, (cy + 6) * CELL, turns);
              glow.roundRect(Math.min(a.x, b.x) + 7, Math.min(a.y, b.y) + 7, CELL * 6 - 14, CELL * 6 - 14, 20).stroke({ width: 9, color: 0xfff1cc });
            }
          }
          glow.alpha = still ? 0.9 : 0.35 + (Math.sin(clock / 260) + 1) * 0.33;

          for (const piece of pieces.values()) {
            if (piece.ring.visible && !still) piece.ring.scale.set(1 + Math.sin(clock / 140) * 0.1);
            piece.squash = Math.max(0, piece.squash - dt / 170);
            const bounce = piece.ring.visible && !still ? Math.abs(Math.sin(clock / 230)) * 7 : 0;
            piece.art.y = -bounce;
            piece.art.scale.set(1.08 + piece.squash * 0.22, 1.08 - piece.squash * 0.22);

            const leg = piece.queue[0];
            if (!leg) continue;
            if (leg.wait && leg.wait > 0) {
              leg.wait -= dt;
              continue;
            }
            piece.t = still ? 1 : Math.min(1, piece.t + dt / leg.ms);
            const arc = Math.sin(Math.PI * piece.t) * leg.lift;
            piece.node.position.set(piece.from.x + (leg.x - piece.from.x) * piece.t, piece.from.y + (leg.y - piece.from.y) * piece.t - arc);
            piece.art.rotation = leg.spin && piece.t < 1 ? piece.t * Math.PI * 4 : 0;
            if (piece.t === 1) {
              piece.queue.shift();
              piece.from = { x: leg.x, y: leg.y };
              piece.t = 0;
              piece.squash = 1;
              if (leg.sound) play(leg.sound);
              if (leg.spin || leg.burst) burst(leg, SEAT_HEX[piece.seat].main);
            }
          }

          for (let i = sparks.length - 1; i >= 0; i--) {
            const spark = sparks[i];
            spark.life -= dt / 800;
            spark.vy += dt * 0.00045;
            spark.g.x += spark.vx * dt;
            spark.g.y += spark.vy * dt;
            spark.g.rotation += dt / 120;
            spark.g.alpha = Math.max(0, spark.life);
            if (spark.life <= 0) {
              spark.g.destroy();
              sparks.splice(i, 1);
            }
          }
        });
        sync.current();
      });

    return () => {
      disposed = true;
      sync.current = () => undefined;
      if (ready) app.destroy(true, { children: true });
    };
    // Redrawn only if your seat changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySeat]);

  useEffect(() => {
    sync.current();
  }, [tokens, legal]);

  return (
    <div className="rounded-[26px] bg-gradient-to-b from-gold-2 via-gold to-[#8a6116] p-[5px] shadow-[0_30px_50px_-20px_rgb(0_0_0/0.85),0_0_40px_-12px_rgb(232_182_76/0.45)]">
      <div ref={host} className="aspect-square overflow-hidden rounded-[22px] bg-ivory" role="img" aria-label="Ludo board" />
      {/* Keyboard and screen-reader access to the same moves as tapping a pawn. */}
      <div className="sr-only">
        {legal.map((id) => (
          <button key={id} type="button" onClick={() => onPick(id)}>
            Move pawn {Number(id.split("-")[1]) + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
