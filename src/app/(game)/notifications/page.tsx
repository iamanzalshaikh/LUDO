"use client";

import { Bell } from "lucide-react";
import { useEffect } from "react";
import { useApi } from "../../lib/api";
import { Empty, Header, Note, Section, Skeleton } from "../../ui/shell";

type Inbox = { data: { id: string; title: string; body: string; created_at: string }[] };

export default function Notifications() {
  const inbox = useApi<Inbox>("/notifications");
  const newest = inbox.data?.data[0]?.created_at;

  // Remembered on this phone, so the home bell only counts what arrived since.
  useEffect(() => {
    if (newest) localStorage.setItem("ludo.seenNotice", newest);
  }, [newest]);

  return (
    <>
      <Header title="Notifications" back="/" />
      <Note text={inbox.error} />
      <Section title="Inbox">
        {!inbox.data && !inbox.error && <Skeleton />}
        {inbox.data?.data.length === 0 && <Empty text="Nothing yet. Announcements will show up here." />}
        {inbox.data?.data.map((item) => (
          <article key={item.id} className="panel flex gap-3 p-4">
            <Bell className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
            <div className="min-w-0">
              <p className="text-sm font-extrabold">{item.title}</p>
              <p className="text-xs text-sage">{item.body}</p>
              <p className="mt-1 text-[10px] text-sage/70">{new Date(item.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
            </div>
          </article>
        ))}
      </Section>
    </>
  );
}
