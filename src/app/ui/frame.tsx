/** The phone-shaped column used by the screens outside the tab bar. */
export default function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-dvh bg-black">
      <div className="table-felt relative mx-auto flex h-full max-w-[430px] flex-col overflow-hidden text-ivory [color-scheme:dark]">{children}</div>
    </div>
  );
}
