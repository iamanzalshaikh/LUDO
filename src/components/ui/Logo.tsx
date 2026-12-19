/** `light` is for dark backgrounds. */
export default function Logo({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 40 40" className="h-10 w-10 shrink-0" role="img" aria-label="Ludo Royale">
        <rect width="40" height="40" rx="11" fill="#111318" />
        <circle cx="13" cy="13" r="5" fill="#17956a" />
        <circle cx="27" cy="13" r="5" fill="#e9a619" />
        <circle cx="13" cy="27" r="5" fill="#d8434e" />
        <circle cx="27" cy="27" r="5" fill="#2f6fd6" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <p className={`text-[15px] font-extrabold tracking-tight ${light ? "text-white" : "text-brand-950"}`}>LUDO</p>
          <p className="mt-1 inline-block rounded-sm bg-accent-400 px-1.5 py-px text-[10px] font-extrabold tracking-[0.22em] text-brand-950">ROYALE</p>
        </div>
      )}
    </div>
  );
}
