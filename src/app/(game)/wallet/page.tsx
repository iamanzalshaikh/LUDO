"use client";

import { ArrowDownLeft, ArrowUpRight, Coins, Plus } from "lucide-react";
import Link from "next/link";
import { useApi } from "../../lib/api";
import { Empty, Header, Note, Section, Skeleton, num } from "../../ui/shell";

type Ledger = { data: { id: string; amount: number; reason: string; created_at: string }[] };
type History = { data: { id: string; status: string; final_rank: number | null; entry_coins: number; payout_coins: number; ended_at: string | null }[] };

const when = (value: string | null) => (value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

function Line({ title, sub, amount }: { title: string; sub: string; amount: number }) {
  const up = amount > 0;
  const Icon = up ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="panel flex items-center gap-3 !rounded-2xl p-3">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${up ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold capitalize">{title}</p>
        <p className="text-xs text-sage">{sub}</p>
      </div>
      <p className={`font-extrabold tabular-nums ${up ? "text-emerald-300" : ""}`}>
        {up ? "+" : "−"}
        {num(Math.abs(amount))}
      </p>
    </div>
  );
}

export default function Wallet() {
  const wallet = useApi<{ balance: number }>("/wallet");
  const ledger = useApi<Ledger>("/wallet/ledger?limit=50");
  const history = useApi<History>("/matches/history?limit=10");

  return (
    <>
      <Header title="Wallet" back="/" />
      <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-gold-2 via-gold to-[#b57f1d] p-6 text-[#2a1b00] shadow-[0_24px_40px_-24px_rgb(232_182_76)]">
        <Coins aria-hidden className="absolute -bottom-6 -right-4 h-36 w-36 opacity-15" />
        <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] opacity-70">Coin balance</p>
        <p className="mt-1 font-display text-4xl font-extrabold tabular-nums">{num(wallet.data?.balance ?? 0)}</p>
        <Link href="/store" className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#2a1b00] px-4 text-sm font-bold text-gold-2">
          <Plus className="h-4 w-4" /> Get coins
        </Link>
      </div>
      <Note text={wallet.error} />

      <Section title="Recent matches">
        {!history.data && !history.error && <Skeleton />}
        {history.data?.data.length === 0 && <Empty text="No matches yet." />}
        {history.data?.data.map((match) => (
          <Line
            key={match.id}
            title={match.status === "cancelled" ? "Cancelled" : match.final_rank === 1 ? "Victory" : `Placed ${match.final_rank ?? "-"}`}
            sub={when(match.ended_at)}
            amount={match.payout_coins || -match.entry_coins}
          />
        ))}
      </Section>

      <Section title="Coin history">
        {!ledger.data && !ledger.error && <Skeleton />}
        {ledger.data?.data.map((row) => (
          <Line key={row.id} title={row.reason.replace(/_/g, " ").toLowerCase()} sub={when(row.created_at)} amount={row.amount} />
        ))}
      </Section>
    </>
  );
}
