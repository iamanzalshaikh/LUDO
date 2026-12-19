"use client";

import { Bell, Check, Clock, Gift, Play, Plus, Store, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, newKey, useApi } from "../lib/api";
import { useSession } from "../lib/store";
import { Avatar, Note, num, useAction } from "../ui/shell";

type Me = { display_name: string; player_code: string; balance: number };
type Streak = { claimable: boolean; next_claim_at: string; streak_day: number; calendar: { day: number; coins: number; claimed: boolean }[] };
type Inbox = { data: { created_at: string }[] };
type Events = { data: { id: string; type: string; status: string; entry_coins: number; player_cap: number; players: number; starts_at: string; joined: boolean }[] };

function countdown(until: string, now: number) {
  const s = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  return [s / 3600, (s / 60) % 60, s % 60].map((part) => String(Math.floor(part)).padStart(2, "0")).join(":");
}

const TILES = [
  { href: "/store", icon: Store, title: "Store", text: "Buy coins" },
  { href: "/friends", icon: Users, title: "Friends", text: "Chat and invite" },
  { href: "/ranks", icon: Trophy, title: "Leaderboard", text: "Top players" },
];

export default function Home() {
  const me = useApi<Me>("/me");
  const streak = useApi<Streak>("/rewards/streak");
  const inbox = useApi<Inbox>("/notifications", 20_000);
  const action = useAction();
  const events = useApi<Events>("/tournaments", 10_000);
  const entry = useAction();
  const open = events.data?.data.filter((e) => e.status === "open") ?? [];
  const join = (id: string) =>
    entry.run(async () => {
      await api("POST", `/tournaments/${id}/join`, {}, newKey());
      return "You are in";
    });
  const [now, setNow] = useState(0);
  const [seen, setSeen] = useState("");

  useEffect(() => {
    // Invite links open here with ?ref=CODE; keep it for the Profile screen.
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) useSession.getState().setReferralCode(ref);
    setSeen(localStorage.getItem("ludo.seenNotice") ?? "");
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const claim = () =>
    action.run(async () => {
      const result = await api<{ coins: number; streak_bonus: number }>("POST", "/rewards/daily/claim", undefined, newKey());
      return `+${num(result.coins + result.streak_bonus)} coins added`;
    });
  const unread = inbox.data?.data.filter((n) => n.created_at > seen).length ?? 0;
  const waiting = streak.data?.claimable === false;

  return (
    <div className="stagger">
      <div className="flex items-center gap-2.5">
        <Link href="/profile" aria-label="Profile">
          <Avatar name={me.data?.display_name} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-extrabold">{me.data?.display_name ?? "Loading…"}</p>
          <p className="text-xs text-sage">ID {me.data?.player_code ?? "········"}</p>
        </div>
        <Link href="/store" aria-label="Get coins" className="panel flex shrink-0 items-center gap-2 !rounded-full py-1.5 pl-1.5 pr-3">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-xs font-black text-[#2a1b00]">₵</span>
          <span className="font-extrabold tabular-nums">{num(me.data?.balance ?? 0)}</span>
          <Plus className="h-4 w-4 text-gold" strokeWidth={3} />
        </Link>
        <Link href="/notifications" aria-label={`Notifications, ${unread} new`} className="relative grid h-10 w-9 shrink-0 place-items-center">
          <Bell className="h-6 w-6 text-gold-2" />
          {unread > 0 && <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold">{unread > 9 ? "9+" : unread}</span>}
        </Link>
      </div>
      <Note text={me.error} />

      <div className="relative mt-4 overflow-hidden rounded-[26px] border border-gold/40 bg-[linear-gradient(150deg,#0d4a36,#052419_70%)] p-5 shadow-[0_30px_50px_-28px_rgb(0_0_0)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/hero.jpg" alt="" className="pointer-events-none absolute right-0 top-0 w-[56%] [mask-image:radial-gradient(closest-side,#000_62%,transparent)]" />
        <p className="relative text-[11px] font-extrabold uppercase tracking-[0.2em] text-sage">Classic board</p>
        <h1 className="gold-text relative mt-1 font-display text-[34px] font-extrabold leading-[1.05]">
          Ludo
          <br />
          Royale
        </h1>
        <p className="relative mt-2 max-w-[55%] text-[13px] text-ivory/80">2 to 4 players. The winner takes the whole pot.</p>
        <Link href="/play" className="btn-gold relative mt-4 w-full text-base">
          <Play className="h-5 w-5 fill-current" /> Play Now
        </Link>
      </div>

      {open.length > 0 && (
        <div>
          <div className="mb-2 mt-5 flex items-center justify-between">
            <h2 className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-gold">Tournaments</h2>
            <Link href="/events" className="text-xs font-bold text-gold-2">
              See all ({open.length})
            </Link>
          </div>
          <div className="space-y-2">
            {open.slice(0, 2).map((e) => (
              <div key={e.id} className="panel flex items-center gap-3 p-3">
                <Trophy className="h-6 w-6 shrink-0 text-gold" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-extrabold capitalize">{e.type.replace(/_/g, " ")}</p>
                  <p className="text-[11px] text-sage">
                    {e.players}/{e.player_cap} joined · Entry {num(e.entry_coins)}
                  </p>
                  <p className="text-[11px] text-sage">{new Date(e.starts_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
                </div>
                {e.joined ? (
                  <Link href="/events" className="btn-line !min-h-10 shrink-0 px-4">
                    <Check className="h-4 w-4" /> Joined
                  </Link>
                ) : (
                  <button type="button" className="btn-gold !min-h-10 shrink-0 px-5" disabled={entry.busy || e.players >= e.player_cap} onClick={() => join(e.id)}>
                    {e.players >= e.player_cap ? "Full" : "Join"}
                  </button>
                )}
              </div>
            ))}
          </div>
          <Note text={entry.note} />
        </div>
      )}

      <div>
        <h2 className="mb-2 mt-5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-gold">Daily bonus</h2>
        <div className="panel p-3.5">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-2 font-extrabold">
              <Gift className="h-4 w-4 text-gold" /> 7-day Streak
            </p>
            <p className="text-xs font-semibold text-sage">Day {streak.data?.streak_day ?? 0} of 7</p>
          </div>
          <div className="grid min-h-[52px] grid-cols-7 gap-1.5">
            {!streak.data && !streak.error && Array.from({ length: 7 }, (_, i) => <div key={i} className="animate-pulse rounded-xl bg-white/10" />)}
            {streak.data?.calendar.map((day) => (
              <div key={day.day} className={`rounded-xl py-2 text-center ${day.claimed ? "bg-gradient-to-b from-gold-2 to-gold text-[#2a1b00]" : "bg-black/30 ring-1 ring-white/10"}`}>
                <p className="text-[10px] font-bold opacity-70">D{day.day}</p>
                {day.claimed ? <Check className="mx-auto mt-0.5 h-4 w-4" strokeWidth={3} /> : <p className="text-[11px] font-extrabold">{day.coins}</p>}
              </div>
            ))}
          </div>
          <button type="button" className="btn-gold mt-3 w-full" disabled={action.busy || !streak.data?.claimable} onClick={claim}>
            {waiting && now ? (
              <>
                <Clock className="h-4 w-4" /> Next Bonus in <span className="tabular-nums">{countdown(streak.data!.next_claim_at, now)}</span>
              </>
            ) : (
              "Claim bonus"
            )}
          </button>
          <Note text={action.note || streak.error} />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2.5">
        {TILES.map(({ href, icon: Icon, title, text }) => (
          <Link key={href} href={href} className="panel p-3 transition active:scale-[0.96]">
            <Icon className="h-6 w-6 text-gold" />
            <p className="mt-2.5 truncate text-[13px] font-extrabold">{title}</p>
            <p className="text-[10.5px] leading-tight text-sage">{text}</p>
          </Link>
        ))}
      </div>

      <p className="mt-4 text-center text-[11px] text-sage/80">Coins are for play only. They have no cash value and cannot be withdrawn.</p>
    </div>
  );
}
