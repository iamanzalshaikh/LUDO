import { Skeleton } from "../ui/shell";

/** Shown the instant a tab is tapped, while its code arrives. */
export default function Loading() {
  return (
    <div className="space-y-4 pt-2">
      <div className="h-8 w-40 animate-pulse rounded-xl bg-white/10" />
      <Skeleton rows={5} />
    </div>
  );
}
