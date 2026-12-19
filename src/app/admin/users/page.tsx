"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useEffect, useState } from "react";
import { adminApi, newKey, useAdmin, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { Field, FormError, Input, Submit } from "@/components/admin/form";
import Modal from "@/components/admin/Modal";
import { PageTitle, Panel, RowButton } from "@/components/admin/parts";
import { count, dateTime, humanize } from "@/components/ui/format";
import { Skeleton } from "@/components/ui/States";
import StatusBadge from "@/components/ui/StatusBadge";

type Player = { id: string; player_code: string; display_name: string; status: string; created_at: string };
type Detail = Player & {
  balance: number;
  providers: string[];
  recent_ledger: { id: string; amount: number; reason: string; created_at: string }[];
};

function PlayerDetail({ id }: { id: string }) {
  const q = useAdminQuery<Detail>(`/admin/users/${id}`);
  const role = useAdmin((s) => s.role);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newKey);
  const block = useAdminMutation<boolean>((blocked) => adminApi("POST", `/admin/users/${id}/block`, { blocked }));
  const reset = useAdminMutation(() => adminApi("POST", `/admin/users/${id}/reset-guest-link`, {}));
  const adjust = useAdminMutation(
    () => adminApi("POST", "/admin/coins/adjust", { user_id: id, amount: Number(amount), reason }, key),
    () => {
      setAmount("");
      setReason("");
      setKey(newKey());
    },
  );
  const user = q.data;
  if (!user) return <Skeleton className="mb-5 h-40" />;

  return (
    <div className="space-y-4 pb-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-2xl font-extrabold tabular-nums">
            {count(user.balance)} <span className="text-sm font-semibold text-slate-400">coins</span>
          </p>
          <p className="text-xs text-slate-500">
            ID {user.player_code} · {user.providers.join(", ") || "no login"}
          </p>
        </div>
        <StatusBadge status={user.status} />
      </div>
      <div className="flex gap-2">
        <RowButton tone={user.status === "active" ? "danger" : "success"} onClick={() => block.mutate(user.status === "active")}>
          {user.status === "active" ? "Block player" : "Unblock player"}
        </RowButton>
        {user.providers.includes("guest") && <RowButton onClick={() => reset.mutate()}>Reset guest link</RowButton>}
      </div>
      <FormError error={block.error ?? reset.error} />

      {(role === "super_admin" || role === "finance") && (
        <form
          className="space-y-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
          onSubmit={(event) => {
            event.preventDefault();
            adjust.mutate();
          }}
        >
          <div className="grid grid-cols-[120px_1fr] gap-3">
            <Field label="Coins (+/−)">
              <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </Field>
            <Field label="Reason">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} required />
            </Field>
          </div>
          <FormError error={adjust.error} />
          <Submit pending={adjust.isPending}>Adjust coins</Submit>
        </form>
      )}

      <ul className="divide-y divide-slate-100 text-sm">
        {user.recent_ledger.map((row) => (
          <li key={row.id} className="flex justify-between gap-3 py-2">
            <span>
              {humanize(row.reason)}
              <span className="block text-[11px] text-slate-400">{dateTime(row.created_at)}</span>
            </span>
            <span className={`font-bold tabular-nums ${row.amount > 0 ? "text-emerald-600" : "text-rose-600"}`}>
              {row.amount > 0 ? "+" : ""}
              {count(row.amount)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Players() {
  const q = useAdminQuery<{ data: Player[] }>("/admin/users");
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) setOpen({ id, name: "Player" });
  }, []);

  const columns: ColumnDef<Player>[] = [
    { accessorKey: "display_name", header: "Player", cell: ({ row }) => <span className="font-semibold">{row.original.display_name}</span> },
    { accessorKey: "player_code", header: "ID" },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "created_at", header: "Joined", cell: ({ row }) => dateTime(row.original.created_at) },
    { id: "open", header: "", cell: ({ row }) => <RowButton onClick={() => setOpen({ id: row.original.id, name: row.original.display_name })}>Manage</RowButton> },
  ];

  return (
    <>
      <PageTitle title="Players" subtitle="The 30 newest players. Use the header search to find anyone else." />
      <Panel>
        <DataTable q={q} data={q.data?.data} columns={columns} empty="No players yet." search="Filter this list…" exportName="players" />
      </Panel>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ""} description="Wallet, status and history">
        {open && <PlayerDetail id={open.id} />}
      </Modal>
    </>
  );
}
