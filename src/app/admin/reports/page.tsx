"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import { adminApi, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { FormError } from "@/components/admin/form";
import { PageTitle, Panel, RowButton, Tabs } from "@/components/admin/parts";
import { dateTime } from "@/components/ui/format";
import StatusBadge from "@/components/ui/StatusBadge";

type Report = { id: string; targetUserId: string; reason: string; status: string; createdAt: string };

export default function Reports() {
  const [status, setStatus] = useState("open");
  const q = useAdminQuery<{ data: Report[] }>(`/admin/reports?status=${status}`);
  const move = useAdminMutation<{ id: string; status: string }>((v) => adminApi("PATCH", `/admin/reports/${v.id}`, { status: v.status }));

  const columns: ColumnDef<Report>[] = [
    { accessorKey: "reason", header: "Reason" },
    { accessorKey: "createdAt", header: "Received", cell: ({ row }) => dateTime(row.original.createdAt) },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Link href={`/admin/users?id=${row.original.targetUserId}`} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 ring-slate-200">
            Player
          </Link>
          {row.original.status === "open" && <RowButton onClick={() => move.mutate({ id: row.original.id, status: "reviewed" })}>Mark reviewed</RowButton>}
          {row.original.status !== "actioned" && (
            <RowButton tone="success" onClick={() => move.mutate({ id: row.original.id, status: "actioned" })}>
              Actioned
            </RowButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageTitle title="Reports" subtitle="Abuse reports sent by players." />
      <FormError error={move.error} />
      <Panel>
        <DataTable
          q={q}
          data={q.data?.data}
          columns={columns}
          empty="Nothing in this queue."
          toolbar={
            <Tabs
              tabs={[
                ["open", "Open"],
                ["reviewed", "Reviewed"],
                ["actioned", "Actioned"],
              ]}
              value={status}
              onChange={setStatus}
            />
          }
        />
      </Panel>
    </>
  );
}
