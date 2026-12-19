"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, FileText, Flag, Gamepad2, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, SlidersHorizontal, Swords, UserCog, UsersRound, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useAdmin, type Role } from "@/components/admin/api";
import GlobalSearch from "@/components/admin/GlobalSearch";
import { initials, humanize } from "@/components/ui/format";
import Logo from "@/components/ui/Logo";
import { Spinner } from "@/components/ui/States";

/** `roles` lists who sees the page besides super_admin; the API enforces the same rule. */
const groups: { title: string; items: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; roles: Role[] }[] }[] = [
  {
    title: "Platform",
    items: [
      { href: "/admin", label: "Overview", icon: LayoutDashboard, roles: ["finance", "support", "content"] },
      { href: "/admin/users", label: "Players", icon: UsersRound, roles: ["support"] },
      { href: "/admin/reports", label: "Reports", icon: Flag, roles: ["support"] },
    ],
  },
  {
    title: "Game",
    items: [
      { href: "/admin/games", label: "Games", icon: Gamepad2, roles: [] },
      { href: "/admin/tournaments", label: "Tournaments", icon: Swords, roles: [] },
      { href: "/admin/wallet", label: "Coins", icon: Wallet, roles: ["finance"] },
      { href: "/admin/content", label: "Content", icon: FileText, roles: ["content"] },
    ],
  },
  {
    title: "System",
    items: [
      { href: "/admin/settings", label: "Settings", icon: SlidersHorizontal, roles: [] },
      { href: "/admin/audit", label: "Audit log", icon: ShieldCheck, roles: [] },
      { href: "/admin/admins", label: "Admins", icon: UserCog, roles: [] },
    ],
  },
];
const items = groups.flatMap((g) => g.items);
const isActive = (pathname: string, href: string) => (href === "/admin" ? pathname === href : pathname.startsWith(href));

const KEY = "ludo-console-sidebar";
const subscribe = (cb: () => void) => {
  window.addEventListener(KEY, cb);
  return () => window.removeEventListener(KEY, cb);
};

function Sidebar({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { email, role, signOut } = useAdmin();
  const visible = groups
    .map((g) => ({ ...g, items: g.items.filter((item) => role === "super_admin" || item.roles.includes(role as Role)) }))
    .filter((g) => g.items.length);
  return (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white px-3 py-4 text-ink">
      <div className={`flex h-14 items-center overflow-hidden rounded-xl ${collapsed ? "w-[52px] px-1" : "px-1"}`}>
        <Logo compact={collapsed} />
      </div>
      <nav className="mt-3 flex-1 overflow-y-auto overflow-x-hidden">
        {visible.map((g) => (
          <div key={g.title} className="mt-4 space-y-0.5">
            <p className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 ${collapsed ? "invisible" : ""}`}>{g.title}</p>
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onNavigate}
                  title={label}
                  className={`relative flex h-10 items-center gap-3 rounded-xl text-sm font-semibold transition ${collapsed ? "justify-center" : "px-3"} ${active ? "text-brand-950" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {active && <motion.span layoutId="console-nav" className="absolute inset-0 rounded-xl bg-gradient-to-r from-accent-300 to-accent-500" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
                  <Icon className="relative h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span className="relative truncate">{label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className={`flex items-center gap-2.5 border-t border-slate-200 pt-3 ${collapsed ? "flex-col" : ""}`}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-400 text-xs font-extrabold text-brand-950">{initials(email)}</span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold">{email}</p>
            <p className="truncate text-[11px] text-slate-500">{humanize(role)}</p>
          </div>
        )}
        <button type="button" aria-label="Sign out" title="Sign out" onClick={signOut} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-rose-500 hover:text-white">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function Header({ collapsed, onToggle, onMenu }: { collapsed: boolean; onToggle: () => void; onMenu: () => void }) {
  const pathname = usePathname();
  const { email, role } = useAdmin();
  const section = items.find((i) => i.href !== "/admin" && pathname.startsWith(i.href)) ?? items[0];
  const iconBtn = "grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100";
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <header className="z-30 flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
      <button type="button" aria-label="Open menu" onClick={onMenu} className={`${iconBtn} lg:hidden`}>
        <Menu className="h-5 w-5" />
      </button>
      <button type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={onToggle} className={`${iconBtn} hidden lg:grid`}>
        <Toggle className="h-5 w-5" />
      </button>
      <nav aria-label="Breadcrumb" className="hidden shrink-0 items-center gap-1.5 text-sm md:flex">
        <span className="text-[16px] font-extrabold tracking-tight text-ink">
          Ludo Royale <span className="text-brand-600">Console</span>
        </span>
        <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
        <Link href={section.href} className="font-semibold text-ink">{section.label}</Link>
      </nav>
      <div className="flex flex-1 justify-center">
        <GlobalSearch />
      </div>
      <p className="hidden shrink-0 text-xs font-medium text-slate-500 xl:block">
        {new Date().toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}
      </p>
      <div className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 py-1 pl-1 pr-1 sm:pr-3">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-400 text-xs font-extrabold text-brand-950">{initials(email)}</span>
        <span className="hidden leading-tight sm:block">
          <span className="block max-w-40 truncate text-[13px] font-bold text-ink">{email}</span>
          <span className="block w-fit rounded-full bg-brand-50 px-1.5 text-[9.5px] font-bold tracking-wide text-brand-700">{role.toUpperCase()}</span>
        </span>
      </div>
    </header>
  );
}

/** Signed-in gate + desktop web layout. The API enforces roles; this only routes people. */
export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  const token = useAdmin((state) => state.token);
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const collapsed = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "1", () => false);
  const signIn = pathname === "/admin/login";

  // The saved session only exists in the browser, so wait for mount before deciding.
  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (ready && !token && !signIn) router.replace("/admin/login");
  }, [ready, token, signIn, router]);

  if (signIn) return <>{children}</>;
  if (!ready || !token)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <Logo />
        <Spinner className="h-5 w-5 text-brand-700" />
      </div>
    );

  const toggle = () => {
    localStorage.setItem(KEY, collapsed ? "0" : "1");
    window.dispatchEvent(new Event(KEY));
  };

  return (
    <div className="flex h-full bg-canvas">
      <aside className={`hidden shrink-0 transition-[width] duration-200 lg:block ${collapsed ? "w-[76px]" : "w-[256px]"}`}>
        <Sidebar collapsed={collapsed} />
      </aside>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div className="relative h-full w-[256px]" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", stiffness: 340, damping: 34 }}>
              <Sidebar onNavigate={() => setOpen(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <Header collapsed={collapsed} onToggle={toggle} onMenu={() => setOpen(true)} />
        <main key={pathname} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1600px] space-y-5 p-4 pb-10 lg:p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
