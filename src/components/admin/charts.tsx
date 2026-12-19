"use client";

import { motion } from "framer-motion";
import { useState } from "react";

/** Round the axis top up to a readable number divisible into quarters. */
const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 4, 6, 8, 10].find((m) => m * step >= v) ?? 10) * step;
};

type Series = { label: string; color: string; values: number[] };
type Props = { labels: string[]; series: Series[]; format?: (n: number) => string; variant: "area" | "bars" };

/** One-axis chart with a hover tooltip: a filled line ("area") or grouped bars. A legend shows for 2+ series. */
export default function Chart({ labels, series, format = (n) => n.toLocaleString("en-IN"), variant }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const n = labels.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - (v / max) * 100;

  return (
    <div className="px-5 pb-4 pt-4">
      <div className="mb-3 flex h-4 justify-end gap-4">
        {series.length > 1 &&
          series.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} /> {s.label}
            </span>
          ))}
      </div>
      <div className="flex gap-2">
        <div className="flex h-52 w-12 flex-col justify-between text-right text-[10px] tabular-nums text-slate-400">
          {[1, 0.75, 0.5, 0.25, 0].map((f) => (
            <span key={f} className="-translate-y-1.5 leading-none first:translate-y-0 last:translate-y-0">{format(max * f)}</span>
          ))}
        </div>
        <div className="relative h-52 flex-1" onMouseLeave={() => setHover(null)}>
          {[0, 25, 50, 75, 100].map((top) => (
            <div key={top} className={`absolute inset-x-0 border-t ${top === 100 ? "border-slate-200" : "border-dashed border-slate-100"}`} style={{ top: `${top}%` }} />
          ))}

          {variant === "area" ? (
            <motion.svg initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
              {series.map((s) => {
                const line = s.values.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join(" ");
                return (
                  <g key={s.label}>
                    <path d={`${line} L${x(n - 1)} 100 L${x(0)} 100 Z`} fill={s.color} opacity={0.12} />
                    <path d={line} fill="none" stroke={s.color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                  </g>
                );
              })}
            </motion.svg>
          ) : (
            <div className="absolute inset-0 flex items-end">
              {labels.map((label, i) => (
                <div key={label} className="flex h-full flex-1 items-end justify-center gap-0.5 px-1.5">
                  {series.map((s) => (
                    <motion.span key={s.label} className="block w-full max-w-7 rounded-t" style={{ background: s.color }} initial={{ height: 0 }} animate={{ height: `${(s.values[i] / max) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.05 }} />
                  ))}
                </div>
              ))}
            </div>
          )}

          {variant === "area" &&
            series.map((s) =>
              s.values.map((v, i) => (
                <span key={`${s.label}-${i}`} className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white ${hover === i ? "scale-125" : ""}`} style={{ left: `${x(i)}%`, top: `${y(v)}%`, background: s.color }} />
              )),
            )}

          {hover !== null && (
            <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-brand-950 px-3 py-2 text-xs text-white shadow-lg" style={{ left: `${Math.min(88, Math.max(12, x(hover)))}%` }}>
              <p className="mb-0.5 text-brand-200">{labels[hover]}</p>
              {series.map((s) => (
                <p key={s.label} className="font-bold tabular-nums">{format(s.values[hover])} <span className="font-normal text-brand-200">{s.label.toLowerCase()}</span></p>
              ))}
            </div>
          )}

          <div className="absolute inset-0 flex">
            {labels.map((label, i) => (
              <button key={label} type="button" aria-label={`${label}: ${series.map((s) => `${format(s.values[i])} ${s.label}`).join(", ")}`} className={`h-full flex-1 ${hover === i ? "bg-brand-600/5" : ""}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
            ))}
          </div>
        </div>
      </div>
      <div className="ml-14 mt-2 flex">
        {labels.map((label) => (
          <span key={label} className="flex-1 text-center text-[11px] font-medium text-slate-500">{label.split(" ")[0]}</span>
        ))}
      </div>
    </div>
  );
}
