"use client";

import { motion } from "framer-motion";
import { Award, Crown, Star } from "lucide-react";
import { useState } from "react";
import { useApi } from "../../lib/api";
import { Avatar, CoinPill, Empty, Header, Note, num } from "../../ui/shell";

type Row = { rank: number; user_id: string; display_name: string; coins: number };
type Board = { data: Row[]; me: Row | null };

const SCOPES = [
  { value: "daily", label: "Today", when: "today" },
  { value: "weekly", label: "Week", when: "of the week" },
  { value: "all_time", label: "All Time", when: "of all time" },
];

/** Podium places in screen order: second, first, third. */
const PLACES = [
  { place: 2, metal: "#cfd9dd", block: "h-20 from-[#8d9ea2]/70", avatar: "h-16 w-16" },
  { place: 1, metal: "#ffd45c", block: "h-28 from-[#c8941a]/80", avatar: "h-24 w-24" },
  { place: 3, metal: "#e59a5f", block: "h-[4.5rem] from-[#a55a2a]/70", avatar: "h-16 w-16" },
];

function Laurel({ flip, color = "#f2b931" }: { flip?: boolean; color?: string }) {
  return (
    <svg viewBox="0 0 24 48" className={`h-12 w-6 shrink-0 ${flip ? "-scale-x-100" : ""}`} aria-hidden fill={color}>
      <path d="M20 46C8 40 3 28 6 8" fill="none" stroke={color} strokeWidth="1.6" />
      {[[6, 8, -20], [5, 16, -45], [6, 24, -55], [9, 32, -68], [14, 40, -80]].map(([x, y, turn]) => (
        <g key={y}>
          <ellipse cx={x - 2.5} cy={y} rx="2.4" ry="5" transform={`rotate(${turn} ${x - 2.5} ${y})`} />
          <ellipse cx={x + 4} cy={y - 2} rx="2" ry="4.2" transform={`rotate(${turn + 75} ${x + 4} ${y - 2})`} />
        </g>
      ))}
    </svg>
  );
}

const Coin = () => (
  <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-[#7a5200]">
    <Star className="h-2.5 w-2.5 fill-current" />
  </span>
);

export default function Ranks() {
  const [scope, setScope] = useState("weekly");
  const board = useApi<Board>(`/leaderboard?scope=${scope}&game=ludo`);
  const wallet = useApi<{ balance: number }>("/wallet");
  const rows = board.data?.data ?? [];
  const me = board.data?.me;

  return (
    <>
      <Header title="Ludo Royale" back="/" right={<CoinPill value={wallet.data?.balance ?? 0} />} />

      <div className="flex items-center justify-center gap-2">
        <Laurel />
        <div className="text-center">
          <h2 className="font-display text-2xl font-extrabold">
            Leader<span className="gold-text">board</span>
          </h2>
          <p className="text-xs text-sage">Top players {SCOPES.find((s) => s.value === scope)!.when}</p>
        </div>
        <Laurel flip />
      </div>

      <div className="panel mt-4 flex gap-1 !rounded-full p-1">
        {SCOPES.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)} className={`relative flex-1 rounded-full py-2.5 text-xs font-extrabold ${scope === value ? "text-[#2a1b00]" : "text-ivory/80"}`}>
            {scope === value && <motion.span layoutId="scope" className="absolute inset-0 rounded-full bg-gradient-to-b from-gold-2 to-gold shadow-[0_0_18px_-4px_rgb(242_185_49/0.9)]" />}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {!board.data && !board.error && <div aria-label="Loading" className="panel mt-5 h-56 animate-pulse" />}
      <div key={scope} className={`mt-5 flex items-end gap-1 ${board.data ? "" : "hidden"}`}>
        {PLACES.map(({ place, metal, block, avatar }, i) => {
          const row = rows[place - 1];
          return (
            <motion.div key={place} className="flex min-w-0 flex-1 flex-col items-center text-center" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, type: "spring", stiffness: 240, damping: 20 }}>
              <Crown className={place === 1 ? "h-8 w-8" : "h-6 w-6"} style={{ color: metal, fill: metal }} />
              <span className={`mt-0.5 grid place-items-center rounded-full border-[3px] bg-felt-3 font-display font-extrabold ${avatar} ${place === 1 ? "text-3xl shadow-[0_0_28px_-4px_rgb(242_185_49/0.8)]" : "text-xl"}`} style={{ borderColor: metal, color: metal }}>
                {row ? row.display_name.slice(0, 1).toUpperCase() : "?"}
              </span>
              <p className={`mt-1.5 w-full truncate font-extrabold ${place === 1 ? "text-sm" : "text-xs"} ${row ? "" : "text-sage/60"}`}>{row?.display_name ?? "Open"}</p>
              <p className="flex items-center gap-1 text-xs font-extrabold text-gold">
                <Coin /> {num(row?.coins ?? 0)}
              </p>
              <div className={`mt-2 flex w-full items-center justify-center rounded-t-2xl border border-b-0 border-white/15 bg-gradient-to-b to-transparent ${block}`} style={{ color: metal }}>
                <Laurel color={metal} />
                <span className="px-0.5 font-display text-3xl font-extrabold">{place}</span>
                <Laurel color={metal} flip />
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="relative flex items-center gap-3 rounded-2xl border border-gold/60 bg-[linear-gradient(100deg,rgb(242_185_49/0.22),#0b3a2b_55%)] px-4 py-3.5 shadow-[0_0_24px_-10px_rgb(242_185_49/0.8)]">
        <Award className="h-8 w-8 shrink-0 text-gold" />
        <p className="text-sm font-extrabold">
          {me ? (
            <>
              You are <span className="text-gold">#{me.rank}</span> with <span className="text-gold">{num(me.coins)}</span> coins won
            </>
          ) : (
            "Win a match to join the leaderboard"
          )}
        </p>
      </div>

      <div className="panel mt-3 overflow-hidden">
        <div className="flex gap-3 bg-white/5 px-3 py-2.5 text-xs font-bold text-sage">
          <span className="w-8 text-center">#</span>
          <span className="flex-1">Player</span>
          <span>Coins Won</span>
        </div>
        <ul className="stagger divide-y divide-white/10">
          {rows.slice(3).map((row) => (
            <li key={row.user_id} className={`flex items-center gap-3 px-3 py-2.5 ${row.user_id === me?.user_id ? "bg-gold/10" : ""}`}>
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-black/30 text-sm font-extrabold">{row.rank}</span>
              <Avatar name={row.display_name} />
              <p className="min-w-0 flex-1 truncate text-sm font-bold">{row.display_name}</p>
              <p className="flex items-center gap-1.5 font-extrabold tabular-nums">
                <Coin /> {num(row.coins)}
              </p>
            </li>
          ))}
        </ul>
        {rows.length <= 3 && <Empty text={board.data ? "Fourth place and below will appear here." : "Loading…"} />}
      </div>
      <Note text={board.error} />
    </>
  );
}
