"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { adminApi, newKey, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { Field, FormError, Input, Submit } from "@/components/admin/form";
import Modal from "@/components/admin/Modal";
import { PageTitle, Panel, RowButton } from "@/components/admin/parts";
import { count, dateTime } from "@/components/ui/format";
import StatusBadge from "@/components/ui/StatusBadge";

type Tournament = { id: string; status: string; entryCoins: number; playerCap: number; startsAt: string; prizePoolCoins: number; vipOnly: boolean };
type Entry = { user_id: string; display_name: string; player_code: string };

function Approve({ id, done }: { id: string; done: () => void }) {
  const q = useAdminQuery<{ data: Entry[] }>(`/admin/tournaments/${id}/entries`);
  const [ranks, setRanks] = useState<Record<string, string>>({});
  const [key] = useState(newKey);
  const approve = useAdminMutation(
    () =>
      adminApi(
        "POST",
        `/admin/tournaments/${id}/approve`,
        {
          ranking: Object.entries(ranks)
            .filter(([, rank]) => rank)
            .map(([user_id, rank]) => ({ user_id, rank: Number(rank) })),
        },
        key,
      ),
    done,
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        approve.mutate();
      }}
    >
      {q.data?.data.length === 0 && <p className="text-sm text-slate-500">No one has joined.</p>}
      {q.data?.data.map((entry) => (
        <div key={entry.user_id} className="grid grid-cols-[1fr_90px] items-center gap-3">
          <p className="text-sm font-semibold">
            {entry.display_name} <span className="font-normal text-slate-400">{entry.player_code}</span>
          </p>
          <Input type="number" min={1} placeholder="Rank" aria-label={`Rank of ${entry.display_name}`} value={ranks[entry.user_id] ?? ""} onChange={(e) => setRanks({ ...ranks, [entry.user_id]: e.target.value })} />
        </div>
      ))}
      <p className="text-xs text-slate-500">First place receives 70% of the pool, second place 30%. This cannot be undone.</p>
      <FormError error={approve.error} />
      <Submit pending={approve.isPending}>Approve and pay prizes</Submit>
    </form>
  );
}

export default function Tournaments() {
  const q = useAdminQuery<{ data: Tournament[] }>("/admin/tournaments");
  const [creating, setCreating] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [form, setForm] = useState({ entry_coins: "100", player_cap: "16", starts_at: "", vip_only: false });
  const create = useAdminMutation(
    () =>
      adminApi("POST", "/admin/tournaments", {
        entry_coins: Number(form.entry_coins),
        player_cap: Number(form.player_cap),
        starts_at: new Date(form.starts_at).toISOString(),
        vip_only: form.vip_only,
      }),
    () => setCreating(false),
  );
  const status = useAdminMutation<{ id: string; status: string }>((v) => adminApi("PATCH", `/admin/tournaments/${v.id}`, { status: v.status }));
  const cancel = useAdminMutation<string>((id) => adminApi("POST", `/admin/tournaments/${id}/cancel`, {}));

  const columns: ColumnDef<Tournament>[] = [
    { accessorKey: "startsAt", header: "Starts", cell: ({ row }) => <span className="font-semibold">{dateTime(row.original.startsAt)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "entryCoins", header: "Entry", cell: ({ row }) => count(row.original.entryCoins) },
    { accessorKey: "playerCap", header: "Cap" },
    { accessorKey: "prizePoolCoins", header: "Pool", cell: ({ row }) => count(row.original.prizePoolCoins) },
    { accessorKey: "vipOnly", header: "VIP", cell: ({ row }) => (row.original.vipOnly ? "Yes" : "—") },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const t = row.original;
        if (["approved", "cancelled"].includes(t.status)) return null;
        return (
          <div className="flex justify-end gap-2">
            {t.status === "open" && <RowButton onClick={() => status.mutate({ id: t.id, status: "locked" })}>Lock</RowButton>}
            {t.status === "locked" && <RowButton onClick={() => status.mutate({ id: t.id, status: "finished" })}>Finish</RowButton>}
            {t.status === "finished" && (
              <RowButton tone="success" onClick={() => setApproving(t.id)}>
                Approve
              </RowButton>
            )}
            <RowButton tone="danger" onClick={() => window.confirm("Cancel and refund every entry?") && cancel.mutate(t.id)}>
              Cancel
            </RowButton>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageTitle title="Tournaments" subtitle="Coin entry and coin prizes only." action="New tournament" onAction={() => setCreating(true)} />
      <FormError error={status.error ?? cancel.error} />
      <Panel>
        <DataTable q={q} data={q.data?.data} columns={columns} empty="No tournaments yet." />
      </Panel>
      <Modal open={creating} onClose={() => setCreating(false)} title="New tournament">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entry coins">
              <Input type="number" min={0} required value={form.entry_coins} onChange={(e) => setForm({ ...form, entry_coins: e.target.value })} />
            </Field>
            <Field label="Player cap">
              <Input type="number" min={2} required value={form.player_cap} onChange={(e) => setForm({ ...form, player_cap: e.target.value })} />
            </Field>
          </div>
          <Field label="Starts at">
            <Input type="datetime-local" required value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={form.vip_only} onChange={(e) => setForm({ ...form, vip_only: e.target.checked })} /> VIP players only
          </label>
          <FormError error={create.error} />
          <Submit pending={create.isPending}>Create</Submit>
        </form>
      </Modal>
      <Modal open={!!approving} onClose={() => setApproving(null)} title="Approve results" description="Enter the finishing positions">
        {approving && <Approve id={approving} done={() => setApproving(null)} />}
      </Modal>
    </>
  );
}
