"use client";

import { animate, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

export type Accent = "brand" | "gold" | "success" | "warning" | "danger" | "info" | "violet";

const accents: Record<Accent, string> = {
  brand: "#2447c7",
  gold: "#d99a00",
  success: "#16a34a",
  warning: "#ea7a0c",
  danger: "#e11d48",
  info: "#0284c7",
  violet: "#7c3aed",
};

const EASE = [0.22, 1, 0.36, 1] as const;

export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("en-IN") }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const fmt = useRef(format);
  useEffect(() => {
    fmt.current = format;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (reduce) {
      node.textContent = fmt.current(value);
      return;
    }
    const controls = animate(0, value, { duration: 1.2, ease: EASE, onUpdate: (v) => (node.textContent = fmt.current(v)) });
    return () => controls.stop();
  }, [value, reduce]);
  return <span ref={ref} className="tabular-nums" />;
}

type Props = {
  label: string;
  /** `undefined` renders a loading placeholder. */
  value: number | undefined;
  format?: (n: number) => string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: Accent;
  href?: string;
  index?: number;
};

/** KPI tile: soft tinted gradient, round icon bubble, pointer tilt and count-up number. */
export default function KpiCard({ label, value, format, hint, icon: Icon, accent = "brand", href, index = 0 }: Props) {
  const color = accents[accent];
  const reduce = useReducedMotion();

  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    e.currentTarget.style.transform = `perspective(600px) rotateY(${px * 10}deg) rotateX(${-py * 10}deg)`;
  };

  const body = (
    <div
      onPointerMove={tilt}
      onPointerLeave={(e) => (e.currentTarget.style.transform = "")}
      style={{ backgroundImage: `linear-gradient(135deg, ${color}22 0%, ${color}0b 55%, #fff 100%)`, borderColor: `${color}2e` }}
      className="relative flex h-full items-center gap-2 overflow-hidden rounded-2xl border bg-white px-3 py-3.5 sm:gap-2.5 sm:px-4 sm:py-4 shadow-[0_14px_30px_-20px_rgb(17_19_24/0.35)] transition-transform duration-200"
    >
      <span aria-hidden className="absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl" style={{ backgroundColor: `${color}2b` }} />
      <motion.span
        className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full sm:h-10 sm:w-10"
        style={{ backgroundColor: `${color}1c`, color, boxShadow: `inset 0 0 0 1px ${color}26` }}
      >
        <Icon className="h-[19px] w-[19px]" />
      </motion.span>
      <div className="relative min-w-0 flex-1 leading-tight">
        <p className="line-clamp-2 text-[11.5px] font-semibold text-slate-600">{label}</p>
        {value === undefined ? (
          <span className="mt-1 block h-5 w-14 animate-pulse rounded-md bg-slate-200/80" />
        ) : (
          <p className="mt-0.5 truncate text-[21px] font-extrabold leading-none tracking-tight text-ink">
            <CountUp value={value} format={format} />
          </p>
        )}
        {hint && <p className="mt-1 line-clamp-2 text-[10.5px] font-medium text-slate-500">{hint}</p>}
      </div>
      {href && <ArrowUpRight className="relative hidden h-3.5 w-3.5 shrink-0 self-start text-slate-400 sm:block" />}
    </div>
  );

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05, duration: 0.5, ease: EASE }} whileTap={href ? { scale: 0.97 } : undefined}>
      {href ? (
        <Link href={href} className="block h-full">
          {body}
        </Link>
      ) : (
        body
      )}
    </motion.div>
  );
}
