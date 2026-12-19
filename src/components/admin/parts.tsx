"use client";

import { motion } from "framer-motion";
import { Plus } from "lucide-react";

export function PageTitle({ title, subtitle, action, onAction }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-[28px]">{title}</h1>
        <span aria-hidden className="mt-1.5 block h-[3px] w-10 rounded-full bg-gradient-to-r from-accent-500 to-accent-300" />
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action && (
        <button type="button" onClick={onAction} className="flex h-10 items-center gap-2 rounded-xl btn-primary px-4 text-sm font-bold transition active:scale-95">
          <Plus className="h-4 w-4 text-accent-400" strokeWidth={3} /> {action}
        </button>
      )}
    </div>
  );
}

export function Panel({ title, action, children, className = "" }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} className={`card overflow-hidden ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50/70 to-transparent px-5 py-3.5">
          <h2 className="text-[15px] font-bold text-ink">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </motion.section>
  );
}

export const RowButton = ({ children, onClick, tone = "brand" }: { children: React.ReactNode; onClick: () => void; tone?: "brand" | "danger" | "success" }) => (
  <button
    type="button"
    onClick={onClick}
    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 transition active:scale-95 ${
      { brand: "bg-brand-50 text-brand-800 ring-brand-100", danger: "bg-white text-rose-600 ring-rose-200", success: "bg-emerald-50 text-emerald-700 ring-emerald-100" }[tone]
    }`}
  >
    {children}
  </button>
);

export const Tabs = ({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) => (
  <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
    {tabs.map(([id, label]) => (
      <button key={id} type="button" onClick={() => onChange(id)} className={`shrink-0 rounded-md px-3 py-1.5 text-[13px] font-semibold transition ${value === id ? "bg-white text-brand-900 shadow-sm" : "text-slate-500 hover:text-ink"}`}>
        {label}
      </button>
    ))}
  </div>
);
