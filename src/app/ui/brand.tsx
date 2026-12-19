import { Crown } from "lucide-react";

export default function Brand() {
  return (
    <div className="flex flex-col items-center">
      <Crown className="h-9 w-9 text-gold" strokeWidth={2.4} />
      <p className="gold-text font-display text-xl font-extrabold">Ludo Royale</p>
    </div>
  );
}
