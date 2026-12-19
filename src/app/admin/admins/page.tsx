"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { adminApi, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import DataTable from "@/components/admin/DataTable";
import { Field, FormError, Input, Select, Submit } from "@/components/admin/form";
import Modal from "@/components/admin/Modal";
import { PageTitle, Panel } from "@/components/admin/parts";
import { humanize } from "@/components/ui/format";
import StatusBadge from "@/components/ui/StatusBadge";

type Admin = { id: string; email: string; role: string; status: string };
const ROLES = ["super_admin", "finance", "support", "content"];
const EMPTY = { email: "", password: "", role: "support" };

export default function Admins() {
  const q = useAdminQuery<{ data: Admin[] }>("/admin/admins");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const create = useAdminMutation(
    () => adminApi("POST", "/admin/admins", form),
    () => {
      setCreating(false);
      setForm(EMPTY);
    },
  );
  const change = useAdminMutation<{ id: string; role: string }>((v) => adminApi("PATCH", `/admin/admins/${v.id}`, { role: v.role }));
  const columns: ColumnDef<Admin>[] = [
    { accessorKey: "email", header: "Email", cell: ({ row }) => <span className="font-semibold">{row.original.email}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      accessorKey: "role",
      header: "Role",
      cell: ({ row }) => (
        <select aria-label="Role" className="h-9 rounded-lg bg-white px-2 text-sm ring-1 ring-slate-200" value={row.original.role} onChange={(e) => change.mutate({ id: row.original.id, role: e.target.value })}>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {humanize(role)}
            </option>
          ))}
        </select>
      ),
    },
  ];
  return (
    <>
      <PageTitle title="Admins" subtitle="Admins sign in with email and password." action="Add admin" onAction={() => setCreating(true)} />
      <FormError error={change.error} />
      <Panel>
        <DataTable q={q} data={q.data?.data} columns={columns} empty="No admins." />
      </Panel>
      <Modal open={creating} onClose={() => setCreating(false)} title="Add admin">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Email">
            <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Password (12+ characters)">
            <Input type="password" minLength={12} required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {humanize(role)}
                </option>
              ))}
            </Select>
          </Field>
          <FormError error={create.error} />
          <Submit pending={create.isPending}>Create admin</Submit>
        </form>
      </Modal>
    </>
  );
}
