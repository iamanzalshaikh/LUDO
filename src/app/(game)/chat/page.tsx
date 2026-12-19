"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, MessageCircle, SendHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, newKey, useApi } from "../../lib/api";
import { useChatSocket } from "../../lib/socket";
import { Avatar, Note, Skeleton } from "../../ui/shell";

type Message = { id: string; sender_id: string; body: string; created_at: string };
type Thread = { data: Message[] };
type Friends = { data: { chat_id: string | null; display_name: string; presence: string | null }[] };

const time = (value: string) => new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const day = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function Chat() {
  const [id, setId] = useState("");
  useEffect(() => setId(new URLSearchParams(window.location.search).get("id") ?? ""), []);
  return id ? <Conversation id={id} /> : <Skeleton />;
}

function Conversation({ id }: { id: string }) {
  const client = useQueryClient();
  const path = `/chats/${id}/messages?limit=100`;
  const me = useApi<{ id: string }>("/me").data?.id;
  const friend = useApi<Friends>("/friends", 10_000).data?.data.find((f) => f.chat_id === id);
  // The socket delivers messages at once; this slow check only covers a dropped connection.
  const [live, setLive] = useState(false);
  const thread = useApi<Thread>(path, live ? 15_000 : 2000);
  const messages = thread.data?.data ?? [];
  const [text, setText] = useState("");
  const [pending, setPending] = useState<{ key: string; body: string; failed?: string }[]>([]);
  const list = useRef<HTMLDivElement>(null);

  const add = (message: Message) =>
    client.setQueryData<Thread>([path], (prev) => (prev && !prev.data.some((m) => m.id === message.id) ? { ...prev, data: [...prev.data, message] } : prev));
  const connected = useChatSocket<Message>(id, add);
  useEffect(() => setLive(connected), [connected]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, pending.length]);

  // Shown immediately; the same key is reused on retry so it is never saved twice.
  const deliver = (key: string, body: string) => {
    setPending((all) => [...all.filter((p) => p.key !== key), { key, body }]);
    api<Message>("POST", `/chats/${id}/messages`, { body, client_msg_id: key })
      .then((message) => {
        add(message);
        setPending((all) => all.filter((p) => p.key !== key));
      })
      .catch((error: Error) => setPending((all) => all.map((p) => (p.key === key ? { ...p, failed: error.message } : p))));
  };

  const send = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    deliver(newKey(), text.trim());
    setText("");
  };

  const mineStyle = "self-end rounded-br-md bg-gradient-to-b from-gold-2 to-gold font-semibold text-[#2a1b00]";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 pb-3">
        <Link href="/friends" aria-label="Back" className="panel grid h-10 w-10 shrink-0 place-items-center !rounded-2xl">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <Avatar name={friend?.display_name} />
        <div className="min-w-0">
          <p className="truncate font-extrabold">{friend?.display_name ?? "Chat"}</p>
          <p className={`text-xs ${friend?.presence === "offline" ? "text-sage" : "text-emerald-400"}`}>{friend?.presence === "in_game" ? "In a game" : friend?.presence === "online" ? "Online" : "Offline"}</p>
        </div>
      </header>

      <div ref={list} className="no-scrollbar min-h-0 flex-1 overflow-y-auto py-3">
        <div className="flex min-h-full flex-col justify-end gap-1.5">
          {!thread.data && !thread.error && <Skeleton />}
          {thread.data && !messages.length && !pending.length && (
            <div className="m-auto text-center text-sage">
              <MessageCircle className="mx-auto h-10 w-10 text-gold/70" />
              <p className="mt-2 text-sm">Say hello 👋</p>
            </div>
          )}
          <AnimatePresence initial={false}>
            {messages.map((message, i) => {
              const mine = message.sender_id === me;
              const newDay = day(message.created_at) !== day(messages[i - 1]?.created_at ?? "1970-01-01");
              return (
                <motion.div key={message.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col">
                  {newDay && <span className="mx-auto my-2 rounded-full bg-black/35 px-3 py-1 text-[10px] font-bold text-sage">{day(message.created_at)}</span>}
                  <div className={`max-w-[80%] rounded-3xl px-4 py-2 text-sm [overflow-wrap:anywhere] ${mine ? mineStyle : "panel self-start !rounded-bl-md"}`}>
                    {message.body}
                    <span className="mt-0.5 block text-right text-[10px] opacity-60">{time(message.created_at)}</span>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {pending.map((p) => (
            <button key={p.key} type="button" disabled={!p.failed} onClick={() => deliver(p.key, p.body)} className={`max-w-[80%] rounded-3xl px-4 py-2 text-left text-sm [overflow-wrap:anywhere] ${mineStyle} ${p.failed ? "" : "opacity-60"}`}>
              {p.body}
              <span className="mt-0.5 block text-right text-[10px]">{p.failed ? `${p.failed} · tap to retry` : "Sending…"}</span>
            </button>
          ))}
        </div>
      </div>

      <Note text={thread.error} />
      <form className="flex shrink-0 gap-2 border-t border-white/10 pt-3" onSubmit={send}>
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" maxLength={500} autoComplete="off" />
        <button type="submit" className="btn-gold !px-4" aria-label="Send" disabled={!text.trim()}>
          <SendHorizontal className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}
