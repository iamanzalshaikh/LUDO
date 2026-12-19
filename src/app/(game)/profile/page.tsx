"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bell, ChevronRight, Coins, Copy, Crown, FileText, Gamepad2, Gift, Megaphone, Pencil, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, newKey, useApi } from "../../lib/api";
import { useSession } from "../../lib/store";
import { Note, num, Skeleton, useAction } from "../../ui/shell";

type Me = { display_name: string; player_code: string; balance: number };
type Referral = { code: string; link: string; reward_coins: number; rewarded_invites: number };
type Settings = { data: { category: string; enabled: boolean }[] };
type PublicConfig = { pages: { terms: string; privacy: string }; support: { email: string } };

const ICONS: Record<string, typeof Bell> = { matches: Gamepad2, rewards: Gift, social: Users, marketing: Megaphone };
const Title = ({ children }: { children: React.ReactNode }) => <h2 className="mb-2 mt-5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-gold">{children}</h2>;

export default function Profile() {
  const me = useApi<Me>("/me");
  const referral = useApi<Referral>("/referral");
  const settings = useApi<Settings>("/notifications/settings");
  const config = useApi<PublicConfig>("/config/public");
  const action = useAction();
  const router = useRouter();
  const client = useQueryClient();
  const mode = useSession((s) => s.mode);
  const [open, setOpen] = useState<"" | "edit" | "invite" | "about">("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const toggle = (panel: typeof open) => setOpen(open === panel ? "" : panel);

  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref") ?? useSession.getState().referralCode;
    if (ref) {
      setCode(ref);
      setOpen("invite");
    }
  }, []);

  const copy = (text: string, done: string) =>
    action.run(async () => {
      await navigator.clipboard.writeText(text);
      return done;
    });

  const signOut = async () => {
    await api("POST", "/auth/logout", {}).catch(() => undefined);
    useSession.getState().signOut();
    client.clear();
    router.replace("/login");
  };

  if (!me.data) return me.error ? <Note text={me.error} /> : <Skeleton rows={5} />;
  const user = me.data;

  return (
    <div className="stagger">
      <h1 className="mb-3 font-display text-xl font-extrabold">Profile</h1>

      <div className="relative flex items-center gap-4 overflow-hidden rounded-2xl border border-gold/35 bg-[linear-gradient(110deg,#0d4434,#06251b)] p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/crown.jpg" alt="" className="pointer-events-none absolute -right-2 top-0 h-full w-36 object-cover [mask-image:radial-gradient(closest-side,#000_55%,transparent)]" />
        <span className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full border-2 border-gold bg-felt-3 font-display text-2xl font-extrabold text-gold-2">
          {user.display_name.slice(0, 1).toUpperCase()}
          <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-gold text-[#2a1b00]">
            <Crown className="h-3.5 w-3.5 fill-current" />
          </span>
        </span>
        <div className="relative min-w-0">
          <p className="truncate text-lg font-extrabold">{user.display_name}</p>
          <button type="button" className="flex items-center gap-1.5 text-xs text-sage" onClick={() => copy(user.player_code, "Player ID copied")}>
            Player ID: {user.player_code} <Copy className="h-3.5 w-3.5 text-gold" />
          </button>
        </div>
      </div>

      <div className="panel mt-3 flex items-center gap-3 p-3.5">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-[#2a1b00]">
          <Coins className="h-5 w-5" />
        </span>
        <Link href="/wallet" className="min-w-0 flex-1">
          <p className="text-xl font-extrabold leading-tight tabular-nums">{num(user.balance)}</p>
          <p className="text-xs text-sage">Your Coins · view history</p>
        </Link>
        <Link href="/store" aria-label="Get coins" className="btn-gold !min-h-11 h-11 w-11 !p-0">
          <Plus className="h-5 w-5" strokeWidth={3} />
        </Link>
      </div>

      <div className="panel mt-3">
        <button
          type="button"
          className="flex w-full items-center gap-3 p-3.5 text-left"
          aria-expanded={open === "edit"}
          onClick={() => {
            setName(user.display_name);
            toggle("edit");
          }}
        >
          <Pencil className="h-5 w-5 text-sage" />
          <span className="flex-1">
            <span className="block text-sm font-extrabold">Edit Profile</span>
            <span className="block text-xs text-sage">Update your display name</span>
          </span>
          <ChevronRight className={`h-5 w-5 transition ${open === "edit" ? "rotate-90" : ""}`} />
        </button>
        {open === "edit" && (
          <form
            className="flex gap-2 px-3.5 pb-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              action.run(async () => {
                await api("PATCH", "/me", { display_name: name });
                setOpen("");
                return "Saved";
              });
            }}
          >
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} aria-label="Display name" autoFocus />
            <button type="submit" className="btn-gold" disabled={action.busy || name.trim().length < 2}>
              Save
            </button>
          </form>
        )}
      </div>
      <Note text={action.note} />

      <Title>Invite &amp; earn</Title>
      <div className="rounded-2xl border border-gold/60 bg-[linear-gradient(110deg,rgb(242_185_49/0.2),rgb(242_185_49/0.03))] shadow-[0_0_24px_-12px_rgb(242_185_49/0.9)]">
        <button type="button" className="flex w-full items-center gap-3 p-3 text-left" aria-expanded={open === "invite"} onClick={() => toggle("invite")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/art/gift.jpg" alt="" className="h-16 w-20 object-cover [mask-image:radial-gradient(closest-side,#000_65%,transparent)]" />
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Invite Friends</span>
            <span className="block text-xs text-ivory/75">Get {num(referral.data?.reward_coins ?? 0)} coins for each friend who joins and plays!</span>
          </span>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-[#2a1b00]">
            <ArrowRight className={`h-5 w-5 transition ${open === "invite" ? "rotate-90" : ""}`} />
          </span>
        </button>
        {open === "invite" && (
          <div className="space-y-2.5 px-3 pb-3">
            <button type="button" className="flex w-full items-center justify-between rounded-xl border border-dashed border-gold/60 px-4 py-3" onClick={() => copy(referral.data?.link ?? "", "Invite link copied")}>
              <span className="font-display text-lg font-extrabold tracking-[0.15em] text-gold-2">{referral.data?.code}</span>
              <span className="flex items-center gap-1.5 text-xs font-bold">
                Copy link <Copy className="h-4 w-4 text-gold" />
              </span>
            </button>
            <p className="text-xs text-sage">Friends rewarded so far: {referral.data?.rewarded_invites ?? 0}</p>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                action.run(async () => {
                  await api("POST", "/referral/apply", { code }, newKey());
                  useSession.getState().setReferralCode("");
                  return "Referral code applied";
                });
              }}
            >
              <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Have a friend's code?" inputMode="numeric" maxLength={8} aria-label="Referral code" />
              <button type="submit" className="btn-line" disabled={action.busy || code.length !== 8}>
                Apply
              </button>
            </form>
          </div>
        )}
      </div>

      <Title>Notifications</Title>
      <div className="panel divide-y divide-white/10 px-3.5">
        {settings.data?.data.map((item) => {
          const Icon = ICONS[item.category] ?? Bell;
          return (
            <label className="flex min-h-12 items-center gap-3" key={item.category}>
              <Icon className="h-5 w-5 text-sage" />
              <span className="flex-1 text-sm font-bold capitalize">{item.category}</span>
              <input
                type="checkbox"
                className="peer sr-only"
                checked={item.enabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  // Flip at once; the request confirms it.
                  client.setQueryData<Settings>(["/notifications/settings"], (prev) => prev && { data: prev.data.map((s) => (s.category === item.category ? { ...s, enabled } : s)) });
                  action.run(async () => {
                    await api("PATCH", "/notifications/settings", { [item.category]: enabled });
                  });
                }}
              />
              <span className="h-7 w-12 rounded-full bg-black/45 p-1 transition after:block after:h-5 after:w-5 after:rounded-full after:bg-ivory after:transition-transform peer-checked:bg-gold peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-gold-2" />
            </label>
          );
        })}
      </div>

      <Title>About</Title>
      <div className="panel">
        <button type="button" className="flex w-full items-center gap-3 p-3.5 text-left" aria-expanded={open === "about"} onClick={() => toggle("about")}>
          <FileText className="h-5 w-5 text-sage" />
          <span className="flex-1 text-sm font-bold">Terms &amp; Privacy</span>
          <ChevronRight className={`h-5 w-5 transition ${open === "about" ? "rotate-90" : ""}`} />
        </button>
        {open === "about" && (
          <div className="space-y-2 px-3.5 pb-3.5 text-xs leading-relaxed text-sage">
            <p>{config.data?.pages.terms}</p>
            <p>{config.data?.pages.privacy}</p>
            <p>Support: {config.data?.support.email}</p>
          </div>
        )}
      </div>

      <Title>Account</Title>
      {mode === "email" ? (
        <button type="button" className="btn-line w-full" onClick={signOut}>
          Sign out
        </button>
      ) : (
        <div className="panel p-4">
          <p className="text-sm font-bold">You are playing as a guest</p>
          <p className="mt-1 text-xs text-sage">Add an email and password to keep your coins on any phone.</p>
          <Link href="/login?mode=register" className="btn-gold mt-3 w-full">
            Save my account
          </Link>
        </div>
      )}
    </div>
  );
}
