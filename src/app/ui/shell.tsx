"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Coins, House, Trophy, UserRound, UsersRound, Swords } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { api, useApi } from "../lib/api";

const TABS = [
  { href: "/events", label: "Events", icon: Swords },
  { href: "/ranks", label: "Ranks", icon: Trophy },
  { href: "/", label: "Home", icon: House },
  { href: "/friends", label: "Friends", icon: UsersRound },
  { href: "/profile", label: "Profile", icon: UserRound },
];

export function Nav() {
  const path = usePathname().replace(/\/$/, "") || "/";
  const friends = useApi<{ data: { incoming: boolean }[] }>("/friends", 10_000);
  const requests = friends.data?.data.filter((f) => f.incoming).length ?? 0;
  const client = useQueryClient();

  // Fetch what the other tabs need ahead of time, so they open with data instead of a spinner.
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const next of ["/me", "/wallet", "/games/ludo/tables", "/leaderboard?scope=weekly&game=ludo", "/tournaments"]) {
        void client.prefetchQuery({ queryKey: [next], queryFn: () => api("GET", next) });
      }
      // The board and dice are the heaviest code; load them before the first match.
      void import("@/components/game/PixiBoard");
      void import("@/components/game/PixiDice");
    }, 600);
    return () => clearTimeout(timer);
  }, [client]);
  if (path === "/match" || path === "/chat") return null;
  return (
    <nav className="grid grid-cols-5 border-t border-gold/15 bg-black/45 px-2 pb-[max(env(safe-area-inset-bottom),0.4rem)] pt-1.5 backdrop-blur-xl">
      {TABS.map(({ href, label, icon: Icon }) => {
        const on = path === href;
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`relative flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[10.5px] font-bold transition ${on ? "text-gold-2" : "text-sage"}`}>
            {on && <motion.span layoutId="tab" className="absolute inset-0 rounded-2xl bg-gold/15 ring-1 ring-gold/30" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
            <Icon className="relative h-5 w-5" strokeWidth={on ? 2.6 : 2} />
            <span className="relative">{label}</span>
            {href === "/friends" && requests > 0 && <span className="absolute right-3 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[10px] text-white">{requests}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function Header({ title, back, right }: { title: string; back?: string; right?: React.ReactNode }) {
  return (
    <header className="mb-4 flex items-center gap-3">
      {back && (
        <Link href={back} aria-label="Back" className="btn-line !min-h-10 h-10 w-10 !p-0">
          <ChevronLeft className="h-5 w-5" />
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{title}</h1>
      {right}
    </header>
  );
}

export function CoinPill({ value }: { value: number }) {
  return (
    <Link href="/wallet" className="panel flex shrink-0 items-center gap-2 !rounded-full py-1.5 pl-1.5 pr-4">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-[#2a1b00]">
        <Coins className="h-4 w-4" />
      </span>
      <span className="font-extrabold tabular-nums">{num(value)}</span>
    </Link>
  );
}

export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-label="Loading" className="space-y-2.5">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="panel h-16 animate-pulse" />
    ))}
  </div>
);

export const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-6">
    <h2 className="mb-2.5 flex items-center gap-3 text-[11px] font-extrabold uppercase tracking-[0.2em] text-gold/80 after:h-px after:flex-1 after:bg-gradient-to-r after:from-gold/30 after:to-transparent">
      {title}
    </h2>
    <div className="stagger space-y-2.5">{children}</div>
  </section>
);

export const Empty = ({ text }: { text: string }) => <p className="panel px-5 py-8 text-center text-sm text-sage">{text}</p>;

export const Avatar = ({ name }: { name?: string }) => (
  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-b from-felt-3 to-felt-2 font-display text-sm font-semibold text-gold-2 ring-1 ring-gold/35">
    {(name ?? "?").slice(0, 1).toUpperCase()}
  </span>
);

/** Runs a write, shows its result or error, blocks double taps and refreshes cached data. */
export function useAction() {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (action: () => Promise<string | void>) => action(),
    onSettled: () => client.invalidateQueries(),
  });
  return { busy: mutation.isPending, note: mutation.error?.message ?? (mutation.data || ""), run: mutation.mutate };
}

export function Note({ text }: { text: string }) {
  return (
    <AnimatePresence>
      {text ? (
        <motion.p role="status" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="my-3 rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm font-semibold text-gold-2">
          {text}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

export const num = (value: number) => value.toLocaleString("en-IN");
