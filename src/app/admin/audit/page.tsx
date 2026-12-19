"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { PageTitle, Panel } from "@/components/admin/parts";
import { dateTime, humanize } from "@/components/ui/format";

type Log = { id: string; action: string; targetType: string; targetId: string; afterJson: unknown; ip: string | null; createdAt: string };

export default function Audit() {
  const q = useAdminQuery<{ data: Log[] }>("/admin/audit-logs");
  const columns: ColumnDef<Log>[] = [
    { accessorKey: "createdAt", header: "When", cell: ({ row }) => dateTime(row.original.createdAt) },
    { accessorKey: "action", header: "Action", cell: ({ row }) => <span className="font-semibold">{humanize(row.original.action)}</span> },
    { id: "target", accessorFn: (r) => `${r.targetType} ${r.targetId}`, header: "Target", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { id: "after", accessorFn: (r) => JSON.stringify(r.afterJson), header: "New value", cell: ({ getValue }) => <span className="line-clamp-2 max-w-sm break-all font-mono text-[11px] text-slate-500">{String(getValue())}</span> },
    { accessorKey: "ip", header: "IP" },
  ];
  return (
    <>
      <PageTitle title="Audit log" subtitle="The latest 50 admin actions. Rows cannot be edited." />
      <Panel>
        <DataTable q={q} data={q.data?.data} columns={columns} empty="No admin actions yet." search="Filter…" exportName="audit-log" />
      </Panel>
    </>
  );
}
