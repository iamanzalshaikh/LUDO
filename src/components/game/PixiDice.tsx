"use client";

import { Application, Container, Graphics, type Ticker } from "pixi.js";
import { useEffect, useRef } from "react";

const PIPS: Record<number, number[][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function drawFace(g: Graphics, value: number) {
  g.clear();
  g.roundRect(-34, -30, 68, 68, 17).fill(0xb9a374);
  g.roundRect(-34, -34, 68, 68, 17).fill(0xfffaee).stroke({ width: 2, color: 0xe8d9ae });
  for (const [x, y] of PIPS[value]) g.circle(x * 17, y * 17, value === 1 ? 10 : 6.5).fill(value === 1 ? 0xd8434e : 0x14302f);
}

/** `rolling` tumbles the die; when it stops it lands on `value`. With `idle` it floats and turns slowly. */
export default function PixiDice({ value = 6, rolling = false, idle = false, size = 96 }: { value?: number; rolling?: boolean; idle?: boolean; size?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef({ value, rolling, idle });
  state.current = { value, rolling, idle };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const app = new Application();
    let disposed = false;
    let ready = false;

    void app
      .init({ width: size, height: size, antialias: true, backgroundAlpha: 0, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true })
      .then(() => {
        if (disposed) return app.destroy(true, { children: true });
        ready = true;
        element.appendChild(app.canvas);
        const die = new Container();
        const face = new Graphics();
        die.addChild(face);
        die.position.set(size / 2, size / 2);
        app.stage.addChild(die);
        const base = size / 96;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let clock = 0;
        let swap = 0;
        let shown = 0;
        let settle = 0;
        let was = false;

        app.ticker.add((ticker: Ticker) => {
          const now = state.current;
          clock += ticker.deltaMS;
          let face_ = now.value;
          if (now.rolling && !still) {
            swap += ticker.deltaMS;
            if (swap > 80) {
              swap = 0;
              shown = (shown % 6) + 1;
              drawFace(face, shown);
            }
            die.rotation += ticker.deltaMS / 55;
            die.scale.set(base * (1 + Math.sin(clock / 70) * 0.12));
            was = true;
            return;
          }
          if (was) {
            was = false;
            settle = 1;
            shown = 0;
          }
          if (face_ !== shown) {
            shown = face_;
            drawFace(face, face_);
          }
          settle = Math.max(0, settle - ticker.deltaMS / 280);
          die.scale.set(base * (1 + Math.sin(settle * Math.PI) * 0.2));
          die.rotation = now.idle && !still ? Math.sin(clock / 900) * 0.22 : -0.08 * settle;
          die.y = size / 2 + (now.idle && !still ? Math.sin(clock / 600) * size * 0.04 : 0);
        });
      });

    return () => {
      disposed = true;
      if (ready) app.destroy(true, { children: true });
    };
  }, [size]);

  return <div ref={host} style={{ width: size, height: size }} aria-hidden />;
}
