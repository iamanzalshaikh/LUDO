import Gate from "../ui/gate";
import { Nav } from "../ui/shell";

export default function GameLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-dvh bg-black">
      <div className="table-felt relative mx-auto flex h-full max-w-[430px] flex-col text-ivory [color-scheme:dark]">
        <Gate>
          <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-[max(env(safe-area-inset-top),1rem)]">{children}</main>
          <Nav />
        </Gate>
      </div>
    </div>
  );
}
