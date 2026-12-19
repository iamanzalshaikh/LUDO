"use client";

import { Spinner } from "@/components/ui/States";
import { AdminError, errorMessage } from "@/components/admin/api";

const control = "w-full rounded-xl bg-slate-50 px-3.5 text-sm text-ink outline-none ring-1 ring-slate-200 transition focus:bg-white focus:ring-2 focus:ring-brand-300 disabled:cursor-not-allowed disabled:text-slate-400";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${control} h-11 ${p.className ?? ""}`} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${control} h-11`} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={2} {...p} className={`${control} resize-none py-2.5`} />;

/** Server message plus the first field errors from a 400. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const details = error instanceof AdminError && Array.isArray(error.details) ? (error.details as { path: string; message: string }[]) : [];
  return (
    <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-100">
      {errorMessage(error)}
      {details.slice(0, 3).map((d) => (
        <p key={String(d.path)} className="mt-0.5 text-rose-600">
          {String(d.path)}: {d.message}
        </p>
      ))}
    </div>
  );
}

export function Submit({ pending, children, tone = "brand" }: { pending: boolean; children: React.ReactNode; tone?: "brand" | "danger" }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className={`mb-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold transition active:scale-[0.98] disabled:opacity-60 ${
        tone === "danger" ? "bg-rose-600 text-white shadow-lg shadow-rose-700/25" : "btn-primary"
      }`}
    >
      {pending && <Spinner />}
      {children}
    </button>
  );
}
