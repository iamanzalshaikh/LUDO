"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAdminQuery } from "@/components/admin/api";
import StatusBadge from "@/components/ui/StatusBadge";

type Player = { id: string; display_name: string; player_code: string; status: string };

/** Header player finder. Ctrl/Cmd + K focuses it, Enter opens the first match. */
export default function GlobalSearch() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const search = term.trim().length > 1 ? term.trim() : undefined;
  const q = useAdminQuery<{ data: Player[] }>(search ? `/admin/users?q=${encodeURIComponent(search)}` : "/admin/users");
  const results = search ? (q.data?.data ?? []).slice(0, 6) : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (id: string) => {
    setTerm("");
    setOpen(false);
    input.current?.blur();
    router.push(`/admin/users?id=${id}`);
  };

  return (
    <div className="relative w-full max-w-md">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-slate-100 px-3 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-300">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          ref={input}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) go(results[0].id);
            if (e.key === "Escape") {
              setTerm("");
              input.current?.blur();
            }
          }}
          aria-label="Search players"
          placeholder="Search players…"
          className="w-full bg-transparent text-sm outline-none"
        />
        <kbd className="hidden shrink-0 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] font-semibold text-slate-400 sm:block">Ctrl K</kbd>
      </label>
      {open && search && (
        <ul className="absolute inset-x-0 top-12 z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          {results.map((c) => (
            <li key={c.id}>
              {/* mousedown fires before the input's blur closes the list */}
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(c.id)} className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-brand-50">
                <span className="truncate text-sm font-semibold text-ink">{c.display_name} <span className="font-normal text-slate-400">{c.player_code}</span></span>
                <StatusBadge status={c.status} />
              </button>
            </li>
          ))}
          {q.data && results.length === 0 && <li className="px-3.5 py-3 text-sm text-slate-500">No player matches.</li>}
        </ul>
      )}
    </div>
  );
}
