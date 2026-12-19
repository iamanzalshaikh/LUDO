"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Ban, Check, Flag, MessageCircle, MoreVertical, Trash2, UserPlus, UserRound, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, useApi } from "../../lib/api";
import { Avatar, Empty, Note, Skeleton, useAction } from "../../ui/shell";

type Friend = { user_id: string; player_code: string; display_name: string; status: string; incoming: boolean; chat_id: string | null; presence: "online" | "in_game" | "offline" | null };

const PRESENCE = {
  online: { label: "Online", color: "text-emerald-400", order: 0 },
  in_game: { label: "In Game", color: "text-amber-400", order: 1 },
  offline: { label: "Offline", color: "text-sage/70", order: 2 },
};

export default function FriendsScreen() {
  const friends = useApi<{ data: Friend[] }>("/friends", 3000);
  const action = useAction();
  const [code, setCode] = useState("");
  const [menu, setMenu] = useState("");

  const act = (method: "POST" | "DELETE", path: string, done: string, body?: unknown) =>
    action.run(async () => {
      await api(method, path, body);
      return done;
    });

  const all = friends.data?.data ?? [];
  const requests = all.filter((f) => f.incoming);
  const sent = all.filter((f) => f.status === "pending" && !f.incoming);
  const mine = all.filter((f) => f.status === "accepted").sort((a, b) => PRESENCE[a.presence ?? "offline"].order - PRESENCE[b.presence ?? "offline"].order);
  const online = mine.filter((f) => f.presence !== "offline").length;

  const identity = (f: Friend) => (
    <>
      <Avatar name={f.display_name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-extrabold">{f.display_name}</p>
        <p className="text-xs text-sage">ID: {f.player_code}</p>
      </div>
    </>
  );

  return (
    <>
      <header className="flex items-center gap-2.5">
        <UsersRound className="h-7 w-7 text-gold" />
        <h1 className="font-display text-xl font-extrabold">Friends</h1>
      </header>

      <div className="text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/squad.jpg" alt="" className="mx-auto w-56 [mask-image:radial-gradient(closest-side,#000_60%,transparent)]" />
        <p className="mx-auto -mt-1 max-w-[17rem] text-sm text-ivory/85">Add friends, play together and compete on the leaderboard!</p>
      </div>

      <form
        className="mt-4 flex gap-2 rounded-2xl border border-gold/50 bg-black/20 p-2 shadow-[0_0_22px_-10px_rgb(242_185_49/0.9)]"
        onSubmit={(event) => {
          event.preventDefault();
          act("POST", "/friends", "Friend request sent", { player_code: code.trim() });
          setCode("");
        }}
      >
        <label className="relative min-w-0 flex-1">
          <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sage" />
          <input className="field !pl-9 !text-sm" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="Enter 8-digit Player ID" inputMode="numeric" maxLength={8} aria-label="Player ID" />
        </label>
        <button type="submit" className="btn-gold !px-4" disabled={action.busy || code.length !== 8}>
          <UserPlus className="h-4 w-4" /> Add
        </button>
      </form>
      <Note text={action.note || friends.error} />

      {requests.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-sm font-extrabold text-gold-2">Friend Requests ({requests.length})</h2>
          <ul className="space-y-2">
            <AnimatePresence>
              {requests.map((f) => (
                <motion.li key={f.user_id} layout initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} className="panel flex items-center gap-3 !rounded-2xl !border-gold/40 p-2.5">
                  {identity(f)}
                  <button type="button" aria-label={`Reject ${f.display_name}`} disabled={action.busy} onClick={() => act("POST", `/friends/${f.user_id}/decline`, "Request rejected")} className="btn-line !min-h-10 h-10 w-10 !p-0">
                    <X className="h-5 w-5" />
                  </button>
                  <button type="button" aria-label={`Accept ${f.display_name}`} disabled={action.busy} onClick={() => act("POST", `/friends/${f.user_id}/accept`, `You and ${f.display_name} are now friends`)} className="btn-gold !min-h-10 h-10 w-10 !p-0">
                    <Check className="h-5 w-5" strokeWidth={3} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}

      <section className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-gold-2">Your Friends ({mine.length})</h2>
          <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Online ({online})
          </p>
        </div>
        {!friends.data && !friends.error && <Skeleton />}
        {friends.data && mine.length === 0 && <Empty text="No friends yet. Share your Player ID from Profile." />}
        <ul className="space-y-2">
          {mine.map((f) => (
            <li key={f.user_id} className="panel !rounded-2xl p-2.5">
              <div className="flex items-center gap-2.5">
                {identity(f)}
                <span className={`flex items-center gap-1.5 text-xs font-bold ${PRESENCE[f.presence ?? "offline"].color}`}>
                  <span className="h-2 w-2 rounded-full bg-current" /> {PRESENCE[f.presence ?? "offline"].label}
                </span>
                {f.chat_id && (
                  <Link href={`/chat?id=${f.chat_id}`} aria-label={`Chat with ${f.display_name}`} className="btn-line !min-h-10 h-10 w-10 !p-0">
                    <MessageCircle className="h-5 w-5" />
                  </Link>
                )}
                <button type="button" aria-label={`Options for ${f.display_name}`} aria-expanded={menu === f.user_id} onClick={() => setMenu(menu === f.user_id ? "" : f.user_id)} className="grid h-10 w-5 place-items-center text-sage">
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>
              {menu === f.user_id && (
                <div className="mt-2.5 flex justify-around border-t border-white/10 pt-2.5 text-xs font-bold text-sage">
                  <button type="button" className="flex items-center gap-1" onClick={() => act("DELETE", `/friends/${f.user_id}`, "Removed")}>
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                  <button type="button" className="flex items-center gap-1" onClick={() => act("POST", `/blocks/${f.user_id}`, "Blocked")}>
                    <Ban className="h-3.5 w-3.5" /> Block
                  </button>
                  <button type="button" className="flex items-center gap-1" onClick={() => act("POST", "/reports", "Reported to support", { target_user_id: f.user_id, reason: "Reported from friends list" })}>
                    <Flag className="h-3.5 w-3.5" /> Report
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {sent.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-sm font-extrabold text-gold-2">Sent Requests ({sent.length})</h2>
          <ul className="space-y-2">
            {sent.map((f) => (
              <li key={f.user_id} className="panel flex items-center gap-3 !rounded-2xl p-2.5">
                {identity(f)}
                <button type="button" className="btn-line !min-h-10 text-xs" onClick={() => act("DELETE", `/friends/${f.user_id}`, "Request cancelled")}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
