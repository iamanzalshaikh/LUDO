"use client";

import { useState } from "react";
import { adminApi, newKey, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import { Field, FormError, Input, Select, Submit, Textarea } from "@/components/admin/form";
import { PageTitle, Panel } from "@/components/admin/parts";
import { Skeleton } from "@/components/ui/States";

function Saved({ on }: { on: boolean }) {
  return on ? <p className="text-xs font-semibold text-emerald-600">Saved</p> : null;
}

function Page({ slug, title }: { slug: string; title: string }) {
  const q = useAdminQuery<string>(`/admin/cms/pages/${slug}`);
  const [draft, setDraft] = useState<string | null>(null);
  const save = useAdminMutation(() => adminApi("PUT", `/admin/cms/pages/${slug}`, { value: draft ?? q.data }));
  return (
    <Panel title={title}>
      <form
        className="space-y-3 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        {q.isPending ? <Skeleton className="h-24" /> : <Textarea rows={6} value={draft ?? q.data ?? ""} onChange={(e) => setDraft(e.target.value)} aria-label={title} />}
        <FormError error={save.error ?? q.error} />
        <Saved on={save.isSuccess} />
        <Submit pending={save.isPending}>Save {title.toLowerCase()}</Submit>
      </form>
    </Panel>
  );
}

export default function Content() {
  const [note, setNote] = useState({ segment: "all", title: "", body: "" });
  const [key, setKey] = useState(newKey);
  const send = useAdminMutation(
    () => adminApi("POST", "/admin/notifications", note, key),
    () => {
      setNote({ segment: "all", title: "", body: "" });
      setKey(newKey());
    },
  );
  return (
    <>
      <PageTitle title="Content" subtitle="Announcements and legal pages shown in the app." />
      <Panel title="Send a notification">
        <form
          className="space-y-3 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            send.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Field label="Audience">
              <Select value={note.segment} onChange={(e) => setNote({ ...note, segment: e.target.value })}>
                <option value="all">All players</option>
                <option value="vip">VIP</option>
                <option value="inactive">Older accounts</option>
              </Select>
            </Field>
            <Field label="Title">
              <Input required value={note.title} onChange={(e) => setNote({ ...note, title: e.target.value })} />
            </Field>
          </div>
          <Field label="Message">
            <Textarea maxLength={500} value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} />
          </Field>
          <p className="text-xs text-slate-500">Saved to each player&apos;s inbox. Phone push is not connected yet.</p>
          <FormError error={send.error} />
          <Saved on={send.isSuccess} />
          <Submit pending={send.isPending}>Send</Submit>
        </form>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Page slug="terms" title="Terms" />
        <Page slug="privacy" title="Privacy" />
      </div>
    </>
  );
}
