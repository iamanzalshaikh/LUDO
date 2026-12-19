"use client";

import { useState } from "react";
import { adminApi, useAdminMutation, useAdminQuery } from "@/components/admin/api";
import { FormError, Input } from "@/components/admin/form";
import { PageTitle, Panel, RowButton } from "@/components/admin/parts";
import { ErrorState, Skeleton } from "@/components/ui/States";

const FIELDS: [string, string, string][] = [
  ["signup_bonus", "Signup bonus", "coins"],
  ["streak_bonus", "7-day streak bonus", "coins"],
  ["referral_reward", "Referral reward", "coins"],
  ["ad_reward_coins", "Rewarded ad", "coins"],
  ["ad_daily_cap", "Rewarded ads per day", "views"],
  ["house_share_percent", "House share of the pot", "%"],
  ["turn_timeout_seconds", "Turn timer", "seconds"],
  ["timeouts_before_remove", "Timeouts before removal", "turns"],
  ["match_gather_seconds", "Wait for more players", "seconds"],
  ["queue_timeout_seconds", "Matchmaking gives up after", "seconds"],
  ["chat_body_max", "Chat message limit", "characters"],
];

function Row({ name, label, unit, current }: { name: string; label: string; unit: string; current: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = useAdminMutation(
    () => adminApi("PATCH", `/admin/config/${name}`, { value: Number(draft) }),
    () => setDraft(null),
  );
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-xs text-slate-500">{unit}</p>
      </div>
      <div className="flex items-center gap-2">
        <Input type="number" min={0} className="!w-32" aria-label={label} value={draft ?? String(current)} onChange={(e) => setDraft(e.target.value)} />
        <RowButton onClick={() => draft !== null && draft !== "" && save.mutate()}>Save</RowButton>
      </div>
      {save.error && (
        <div className="w-full">
          <FormError error={save.error} />
        </div>
      )}
    </li>
  );
}

export default function Settings() {
  const q = useAdminQuery<Record<string, number>>("/admin/config");
  return (
    <>
      <PageTitle title="Settings" subtitle="Changes apply within a few seconds, without a deploy. Every change is audited." />
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <Panel>
        {q.data ? (
          <ul className="divide-y divide-slate-100 px-5">
            {FIELDS.map(([name, label, unit]) => (
              <Row key={name} name={name} label={label} unit={unit} current={q.data[name]} />
            ))}
          </ul>
        ) : (
          <Skeleton className="m-5 h-60" />
        )}
      </Panel>
    </>
  );
}
