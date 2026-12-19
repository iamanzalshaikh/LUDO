import ConsoleShell from "@/components/admin/ConsoleShell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-dvh bg-canvas text-ink [color-scheme:light]">
      <ConsoleShell>{children}</ConsoleShell>
    </div>
  );
}
