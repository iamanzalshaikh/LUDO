"use client";

import { useState } from "react";
import { adminApi, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import { Field, FormError, Input, Submit } from "@/components/admin/form";
import Modal from "@/components/admin/Modal";
import { PageTitle, Panel, RowButton } from "@/components/admin/parts";
import { count } from "@/components/ui/format";
import { ErrorState, Skeleton } from "@/components/ui/States";
import StatusBadge from "@/components/ui/StatusBadge";

type Table = { id: string; entryCoins: number; playerCap: number };
type Game = { id: string; name: string; enabled: boolean; tables: Table[] };
type Board = { data: { rank: number; user_id: string; display_name: string; coins: number }[] };
type Draft = { game: Game; rows: { entry_coins: string; player_cap: string }[] };

export default function Games() {
  const q = useAdminQuery<{ data: Game[] }>("/admin/games");
  const board = useAdminQuery<Board>("/admin/leaderboards");
  const [edit, setEdit] = useState<Draft | null>(null);
  const toggle = useAdminMutation<Game>((g) => adminApi("PATCH", `/admin/games/${g.id}`, { enabled: !g.enabled }));
  const save = useAdminMutation(
    () => adminApi("PUT", `/admin/games/${edit!.game.id}/tables`, { tables: edit!.rows.map((r) => ({ entry_coins: Number(r.entry_coins), player_cap: Number(r.player_cap) })) }),
    () => setEdit(null),
  );
  const reset = useAdminMutation<string>((scope) => adminApi("POST", `/admin/leaderboards/${scope}/reset`, {}));
  const remove = useAdminMutation<string>((user_id) => adminApi("POST", "/admin/leaderboards/remove-user", { user_id }));

  const update = (index: number, field: "entry_coins" | "player_cap", value: string) =>
    setEdit((e) => e && { ...e, rows: e.rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)) });

  return (
    <>
      <PageTitle title="Games" subtitle="Switch games on or off and set the entry tables." />
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <FormError error={toggle.error ?? reset.error ?? remove.error} />
      {q.isPending && <Skeleton className="h-40" />}
      {q.data?.data.map((game) => (
        <Panel
          key={game.id}
          title={game.name}
          action={
            <div className="flex items-center gap-2">
              <StatusBadge status={game.enabled ? "active" : "inactive"} />
              <RowButton tone={game.enabled ? "danger" : "success"} onClick={() => toggle.mutate(game)}>
                {game.enabled ? "Disable" : "Enable"}
              </RowButton>
              <RowButton onClick={() => setEdit({ game, rows: game.tables.map((t) => ({ entry_coins: String(t.entryCoins), player_cap: String(t.playerCap) })) })}>Edit tables</RowButton>
            </div>
          }
        >
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            {[...game.tables]
              .sort((a, b) => a.entryCoins - b.entryCoins)
              .map((t) => (
                <div key={t.id} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
                  <p className="text-xl font-extrabold tabular-nums">{count(t.entryCoins)}</p>
                  <p className="text-xs text-slate-500">entry coins · up to {t.playerCap} players</p>
                </div>
              ))}
          </div>
        </Panel>
      ))}

      <Panel
        title="All-time leaderboard"
        action={
          <div className="flex gap-2">
            {[
              ["daily", "Reset daily"],
              ["weekly", "Reset weekly"],
              ["all_time", "Reset all-time"],
            ].map(([scope, label]) => (
              <RowButton key={scope} tone="danger" onClick={() => window.confirm(`${label} leaderboard?`) && reset.mutate(scope)}>
                {label}
              </RowButton>
            ))}
          </div>
        }
      >
        <ul className="divide-y divide-slate-100 px-5 text-sm">
          {board.data?.data.length === 0 && <li className="py-8 text-center text-slate-500">No winners yet.</li>}
          {board.data?.data.slice(0, 10).map((row) => (
            <li key={row.user_id} className="flex items-center gap-3 py-2.5">
              <span className="font-semibold">
                #{row.rank} {row.display_name}
              </span>
              <span className="ml-auto font-bold tabular-nums">{count(row.coins)}</span>
              <RowButton tone="danger" onClick={() => window.confirm(`Remove ${row.display_name} from rankings?`) && remove.mutate(row.user_id)}>
                Remove
              </RowButton>
            </li>
          ))}
        </ul>
      </Panel>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Entry tables" description={edit?.game.name}>
        {edit && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            {edit.rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                <Field label="Entry coins">
                  <Input type="number" min={1} required value={row.entry_coins} onChange={(e) => update(i, "entry_coins", e.target.value)} />
                </Field>
                <Field label="Player cap">
                  <Input type="number" min={2} max={4} required value={row.player_cap} onChange={(e) => update(i, "player_cap", e.target.value)} />
                </Field>
                <RowButton tone="danger" onClick={() => setEdit({ ...edit, rows: edit.rows.filter((_, x) => x !== i) })}>
                  Remove
                </RowButton>
              </div>
            ))}
            <RowButton onClick={() => setEdit({ ...edit, rows: [...edit.rows, { entry_coins: "", player_cap: "4" }] })}>Add table</RowButton>
            <FormError error={save.error} />
            <Submit pending={save.isPending}>Save tables</Submit>
          </form>
        )}
      </Modal>
    </>
  );
}
