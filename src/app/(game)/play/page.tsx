"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, Trophy, Users } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api, useApi } from "../../lib/api";
import { CoinPill, Header, Note, Skeleton, num, useAction } from "../../ui/shell";

const PixiDice = dynamic(() => import("@/components/game/PixiDice"), { ssr: false });

type Tables = { data: { id: string; entry_coins: number; player_cap: number; affordable: boolean }[] };
type Ticket = { status: "idle" | "queued" | "matched"; reason?: string; queue_size?: number; match?: { id: string } };

const TIERS = [
  { name: "Bronze", tint: "from-[#c08457]/25" },
  { name: "Silver", tint: "from-[#c9d6dc]/20" },
  { name: "Gold", tint: "from-gold/30" },
];

export default function Play() {
  const router = useRouter();
  const tables = useApi<Tables>("/games/ludo/tables");
  const wallet = useApi<{ balance: number }>("/wallet");
  const action = useAction();
  const client = useQueryClient();
  const key = ["/matchmaking/current"];
  // Polling keeps this player's place in the queue and picks up a running match.
  const ticket = useQuery({
    queryKey: key,
    queryFn: () => api<Ticket>("GET", "/matchmaking/current"),
    refetchInterval: 1000,
    gcTime: 0,
  });
  const queue = ticket.data?.status === "queued" ? ticket.data : null;
  const matchId = ticket.data?.match?.id;

  useEffect(() => {
    if (matchId) router.replace(`/match?id=${matchId}`);
  }, [matchId, router]);

  const join = (tableId: string) =>
    action.run(async () => {
      client.setQueryData(key, await api<Ticket>("POST", "/matchmaking/join", { game_code: "ludo", table_id: tableId }));
    });

  const leave = () =>
    action.run(async () => {
      await api("POST", "/matchmaking/leave", {});
      client.setQueryData(key, { status: "idle" });
    });

  return (
    <>
      <Header title="Choose a table" back="/" right={<CoinPill value={wallet.data?.balance ?? 0} />} />
      {queue ? (
        <div className="panel mt-10 flex flex-col items-center px-6 py-10 text-center">
          <div className="relative grid h-40 w-40 place-items-center">
            <span className="absolute inset-0 animate-ping rounded-full border border-gold/40 [animation-duration:1.8s]" />
            <span className="absolute inset-4 rounded-full border border-gold/25" />
            <PixiDice rolling size={104} />
          </div>
          <h2 className="gold-text mt-5 font-display text-2xl font-extrabold">Finding players</h2>
          <p className="mt-2 text-sm text-sage">{queue.queue_size ?? 1} waiting. Coins are taken only when the match starts.</p>
          <button type="button" className="btn-line mt-6 w-full" onClick={leave} disabled={action.busy}>
            Cancel search
          </button>
        </div>
      ) : (
        <div className="stagger space-y-3">
          {!tables.data && !tables.error && <Skeleton />}
          {tables.data?.data.map((table, i) => {
            const tier = TIERS[Math.min(i, TIERS.length - 1)];
            return (
              <div key={table.id} className={`panel bg-gradient-to-br ${tier.tint} to-transparent p-4`}>
                <div className="flex items-center justify-between">
                  <p className="font-display text-sm font-semibold text-gold-2">{tier.name} table</p>
                  <p className="flex items-center gap-1.5 text-xs font-bold text-sage">
                    <Users className="h-3.5 w-3.5" /> up to {table.player_cap}
                  </p>
                </div>
                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-widest text-sage">Entry</p>
                    <p className="flex items-center gap-2 text-2xl font-extrabold tabular-nums">
                      <Coins className="h-5 w-5 text-gold" /> {num(table.entry_coins)}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-gold/90">
                      <Trophy className="h-3.5 w-3.5" /> Pot up to {num(table.entry_coins * table.player_cap)}
                    </p>
                  </div>
                  <button type="button" className="btn-gold min-w-24" disabled={!table.affordable || action.busy} onClick={() => join(table.id)}>
                    {table.affordable ? "Join" : "Low coins"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!queue && (
        <p className="panel mt-3 p-4 text-xs leading-relaxed text-sage">
          <span className="mb-1 block text-sm font-extrabold text-gold-2">How a table works</span>
          Join and wait for at least one more player. Coins are taken only when the match starts, and the winner takes the pot. If nobody joins in time, you pay nothing.
        </p>
      )}
      <Note text={action.note || (ticket.data?.reason === "NO_OPPONENT" ? "No opponent found. No coins were taken." : tables.error)} />
    </>
  );
}
