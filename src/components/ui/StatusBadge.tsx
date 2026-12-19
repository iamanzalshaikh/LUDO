import { humanize } from "./format";
import { toneFor, toneStyles } from "./tones";

const labels: Record<string, string> = {};

export default function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = toneStyles[toneFor(status)];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${tone.soft}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
      {label ?? labels[status] ?? humanize(status)}
    </span>
  );
}
