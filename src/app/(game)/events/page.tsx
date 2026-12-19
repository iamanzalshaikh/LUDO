"use client";

import { CalendarClock, Crown, Trophy } from "lucide-react";
import { api, newKey, useApi } from "../../lib/api";
import { Empty, Header, Note, num, Skeleton, useAction } from "../../ui/shell";

type Tournament = { id: string; type: string; status: string; entry_coins: number; player_cap: number; players: number; starts_at: string; prize_pool_coins: number; vip_only: boolean; joined: boolean };

export default function Events() {
  const list = useApi<{ data: Tournament[] }>("/tournaments", 10_000);
  const action = useAction();

  const act = (id: string, verb: "join" | "leave") =>
    action.run(async () => {
      await api("POST", `/tournaments/${id}/${verb}`, {}, newKey());
      return verb === "join" ? "You are in" : "You left and your coins were refunded";
    });

  return (
    <>
      <Header title="Tournaments" />
      <Note text={action.note || list.error} />
      {!list.data && !list.error && <Skeleton />}
      {list.data?.data.length === 0 && <Empty text="No tournaments right now. New ones appear here when the team opens them." />}
      <details className="panel mb-3 p-4">
        <summary className="list-none text-sm font-extrabold text-gold-2">How tournaments work (tap to read)</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-sage">
          <li>Join while it is open. Your entry coins go into the prize pool.</li>
          <li>You can leave and get your coins back until entries are locked.</li>
          <li>The organiser runs the games and enters the final places.</li>
          <li>First place receives 70% of the pool and second place 30%.</li>
        </ol>
      </details>
      <div className="stagger space-y-3">
        {list.data?.data.map((event) => (
          <div className="panel overflow-hidden" key={event.id}>
            <div className="bg-gradient-to-br from-gold/25 to-transparent p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-2 font-display text-sm font-semibold capitalize">
                  {event.vip_only && <Crown className="h-4 w-4 text-gold" />}
                  {event.type.replace(/_/g, " ")}
                </p>
                <span className="rounded-full bg-black/35 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-gold-2">{event.status}</span>
              </div>
              <p className="gold-text mt-3 flex items-center gap-2 font-display text-3xl font-extrabold">
                <Trophy className="h-6 w-6 shrink-0 text-gold" /> {num(event.entry_coins * event.player_cap)}
              </p>
              <p className="text-xs font-bold text-ivory/70">Prize when full · {num(event.prize_pool_coins)} in the pool now</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-sage">
                <CalendarClock className="h-3.5 w-3.5" /> {new Date(event.starts_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
            <div className="p-4">
              <div className="mb-1.5 flex justify-between text-xs font-bold text-sage">
                <span>Entry {num(event.entry_coins)}</span>
                <span>
                  {event.players}/{event.player_cap} joined
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/35">
                <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-2" style={{ width: `${Math.min(100, (event.players / event.player_cap) * 100)}%` }} />
              </div>
              {event.status === "open" && (
                <div className="mt-4 flex gap-2">
                  {event.joined ? (
                    <button type="button" className="btn-line flex-1" disabled={action.busy} onClick={() => act(event.id, "leave")}>
                      You are in · Leave and refund
                    </button>
                  ) : (
                    <button type="button" className="btn-gold flex-1" disabled={action.busy || event.players >= event.player_cap} onClick={() => act(event.id, "join")}>
                      {event.players >= event.player_cap ? "Full" : "Join"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
