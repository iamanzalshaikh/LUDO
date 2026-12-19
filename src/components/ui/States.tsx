"use client";

import { AlertTriangle, Loader2, RotateCw } from "lucide-react";
import { AdminError } from "@/components/admin/api";

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-slate-200/70 ${className}`} />;
}

export function EmptyState({ text }: { text: string }) {
  return <p className="card py-10 text-center text-sm text-slate-500">{text}</p>;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof AdminError ? error : null;
  const message = e?.status === 403 ? "Your role does not have access to this." : (e?.message ?? "Couldn't load this. Check your connection.");
  return (
    <div className="card flex flex-col items-center gap-2 px-5 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-50 text-rose-600">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold text-ink">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-1 flex items-center gap-1.5 rounded-xl bg-brand-50 px-4 py-2 text-[13px] font-semibold text-brand-800 ring-1 ring-brand-100">
          <RotateCw className="h-4 w-4" /> Retry
        </button>
      )}
    </div>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} />;
}
