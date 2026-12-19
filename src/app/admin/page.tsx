"use client";

import { Activity, Banknote, Gamepad2, IndianRupee, Swords, UserPlus, UsersRound } from "lucide-react";
import { useAdminQuery } from "@/components/admin/api";
import Chart from "@/components/admin/charts";
import KpiCard from "@/components/admin/KpiCard";
import { PageTitle, Panel } from "@/components/admin/parts";
import { rupees } from "@/components/ui/format";
import { ErrorState, Skeleton } from "@/components/ui/States";

type Dashboard = {
  live_sessions: number;
  users: number;
  signups_today: number;
  revenue_today_minor: number;
  revenue_month_minor: number;
  active_games: number;
  running_tournaments: number;
  series: { day: string; signups: number; coins_in: number; coins_out: number }[];
};

export default function Overview() {
  const q = useAdminQuery<Dashboard>("/admin/dashboard");
  const d = q.data;
  const labels = d?.series.map((row) => new Date(row.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" })) ?? [];

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageTitle title="Overview" subtitle="Live numbers from the game server." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Players" value={d?.users} icon={UsersRound} accent="brand" href="/admin/users" />
        <KpiCard label="Signups today" value={d?.signups_today} icon={UserPlus} accent="success" index={1} />
        <KpiCard label="Live sessions" value={d?.live_sessions} icon={Activity} accent="info" index={2} />
        <KpiCard label="Games enabled" value={d?.active_games} icon={Gamepad2} accent="violet" index={3} />
        <KpiCard label="Revenue today" value={d?.revenue_today_minor} format={(v) => rupees(Math.round(v))} icon={IndianRupee} accent="gold" index={4} />
        <KpiCard label="Revenue this month" value={d?.revenue_month_minor} format={(v) => rupees(Math.round(v))} icon={Banknote} accent="warning" index={5} />
        <KpiCard label="Running tournaments" value={d?.running_tournaments} icon={Swords} accent="danger" index={6} href="/admin/tournaments" />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="New players, last 7 days">
          {d ? <Chart variant="bars" labels={labels} series={[{ label: "Signups", color: "#f5b301", values: d.series.map((r) => r.signups) }]} /> : <Skeleton className="m-5 h-56" />}
        </Panel>
        <Panel title="Coin flow, last 7 days">
          {d ? (
            <Chart
              variant="area"
              labels={labels}
              series={[
                { label: "Issued", color: "#16a34a", values: d.series.map((r) => r.coins_in) },
                { label: "Spent", color: "#e11d48", values: d.series.map((r) => r.coins_out) },
              ]}
            />
          ) : (
            <Skeleton className="m-5 h-56" />
          )}
        </Panel>
      </div>
    </>
  );
}
