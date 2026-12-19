"use client";

import { useMutation } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowDownLeft, ArrowUpRight, Coins, IndianRupee } from "lucide-react";
import Link from "next/link";
import { adminFetch, useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { FormError } from "@/components/admin/form";
import KpiCard from "@/components/admin/KpiCard";
import { PageTitle, Panel, RowButton } from "@/components/admin/parts";
import { count, dateTime, humanize, rupees } from "@/components/ui/format";

type Row = { id: string; user_id: string; amount: number; reason: string; created_at: string };
type Totals = { credits: number; debits: number; net: number; verified_purchase_minor: number };

export default function CoinLedger() {
  const totals = useAdminQuery<Totals>("/admin/economy/totals");
  const q = useAdminQuery<{ data: Row[] }>("/admin/wallet/ledger");
  const download = useMutation({
    mutationFn: async () => {
      const blob = await (await adminFetch("GET", "/admin/wallet/ledger/export")).blob();
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement("a"), { href: url, download: "ledger.csv" }).click();
      URL.revokeObjectURL(url);
    },
  });

  const columns: ColumnDef<Row>[] = [
    { accessorKey: "created_at", header: "When", cell: ({ row }) => dateTime(row.original.created_at) },
    { accessorKey: "reason", header: "Reason", cell: ({ row }) => <span className="font-semibold">{humanize(row.original.reason)}</span> },
    {
      accessorKey: "amount",
      header: "Coins",
      cell: ({ row }) => (
        <span className={`font-bold tabular-nums ${row.original.amount > 0 ? "text-emerald-600" : "text-rose-600"}`}>
          {row.original.amount > 0 ? "+" : ""}
          {count(row.original.amount)}
        </span>
      ),
    },
    {
      id: "player",
      header: "",
      cell: ({ row }) => (
        <Link className="text-xs font-semibold underline" href={`/admin/users?id=${row.original.user_id}`}>
          Player
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageTitle title="Coins" subtitle="Append-only ledger. Corrections are new rows." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Coins issued" value={totals.data?.credits} icon={ArrowDownLeft} accent="success" />
        <KpiCard label="Coins spent" value={totals.data && -totals.data.debits} icon={ArrowUpRight} accent="danger" index={1} />
        <KpiCard label="In circulation" value={totals.data?.net} icon={Coins} accent="gold" index={2} />
        <KpiCard label="Verified purchases" value={totals.data?.verified_purchase_minor} format={(v) => rupees(Math.round(v))} icon={IndianRupee} accent="violet" index={3} />
      </div>
      <FormError error={download.error} />
      <Panel title="Latest 50 rows" action={<RowButton onClick={() => download.mutate()}>Export CSV (up to 5,000 rows)</RowButton>}>
        <DataTable q={q} data={q.data?.data} columns={columns} empty="No coin movements yet." search="Filter by reason…" />
      </Panel>
    </>
  );
}
