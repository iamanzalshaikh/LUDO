"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { enterGuest, logIn, register } from "../lib/api";
import { useSession } from "../lib/store";
import Brand from "../ui/brand";
import Frame from "../ui/frame";

export default function Login() {
  const router = useRouter();
  const client = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const guest = useSession((s) => s.mode === "guest");

  useEffect(() => {
    setCreating(new URLSearchParams(window.location.search).get("mode") === "register");
  }, []);

  const submit = useMutation({
    mutationFn: (how: "form" | "guest") => (how === "guest" ? enterGuest() : creating ? register(email, password, name) : logIn(email, password)),
    onSuccess: () => {
      // Nothing cached for the previous player may show for this one.
      client.clear();
      router.replace("/");
    },
  });
  const message = submit.error?.message === "Request is not valid" ? "Check your email, and use a password of 8 characters or more." : submit.error?.message;

  return (
    <Frame>
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-8 pt-[max(env(safe-area-inset-top),2rem)]">
        <Brand />
        <div className="my-auto py-6">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-black/30 p-1">
            {[false, true].map((mode) => (
              <button key={String(mode)} type="button" onClick={() => { setCreating(mode); submit.reset(); }} className={`rounded-xl py-2.5 text-sm font-extrabold transition ${creating === mode ? "bg-gradient-to-b from-gold-2 to-gold text-[#2a1b00]" : "text-sage"}`}>
                {mode ? "Create account" : "Sign in"}
              </button>
            ))}
          </div>
          <form
            className="panel space-y-3 p-5"
            onSubmit={(event) => {
              event.preventDefault();
              submit.mutate("form");
            }}
          >
            {creating && <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" autoComplete="nickname" minLength={2} maxLength={24} required />}
            <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" autoComplete="email" required />
            <div className="relative">
              <input className="field !pr-12" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={creating ? "Password (8+ characters)" : "Password"} aria-label="Password" autoComplete={creating ? "new-password" : "current-password"} minLength={creating ? 8 : 1} required />
              <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-sage">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {message && (
              <p role="alert" className="rounded-xl bg-rose-500/15 px-3 py-2 text-sm font-semibold text-rose-200">
                {message}
              </p>
            )}
            <button type="submit" className="btn-gold w-full" disabled={submit.isPending}>
              {submit.isPending ? "Please wait…" : creating ? "Create account" : "Sign in"}
            </button>
          </form>
          {guest ? (
            <button type="button" className="btn-line mt-4 w-full" onClick={() => router.replace("/")}>
              Not now
            </button>
          ) : (
            <button type="button" className="btn-line mt-4 w-full" disabled={submit.isPending} onClick={() => submit.mutate("guest")}>
              Play as guest
            </button>
          )}
        </div>
        <p className="text-center text-[11px] text-sage">Coins are for play only. They have no cash value.</p>
      </div>
    </Frame>
  );
}
