"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { useMemo } from "react";
import { num } from "../../ui/shell";

/** Full-screen "payment done" moment: coin burst, drawn tick and the new balance. */
export default function Success({ coins, balance, onClose }: { coins: number; balance?: number; onClose: () => void }) {
  const burst = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => {
        const angle = (i / 28) * Math.PI * 2;
        const reach = 110 + (i % 4) * 38;
        return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, size: 10 + (i % 3) * 6, delay: 0.35 + (i % 5) * 0.03 };
      }),
    [],
  );

  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Payment successful" className="fixed inset-0 z-50 mx-auto flex max-w-[430px] flex-col items-center justify-center bg-[#04231a]/97 px-8 text-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="relative grid h-40 w-40 place-items-center">
        {burst.map((coin, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="absolute rounded-full bg-gradient-to-b from-gold-2 to-gold shadow-[0_0_10px_rgb(242_185_49/0.7)]"
            style={{ width: coin.size, height: coin.size }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0 }}
            animate={{ x: coin.x, y: [0, coin.y - 40, coin.y + 60], opacity: [0, 1, 0], scale: 1 }}
            transition={{ duration: 1.4, delay: coin.delay, ease: "easeOut" }}
          />
        ))}
        <motion.span className="grid h-32 w-32 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold shadow-[0_0_60px_-6px_rgb(242_185_49/0.9)]" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 240, damping: 16 }}>
          <svg viewBox="0 0 52 52" className="h-16 w-16" fill="none" stroke="#2a1b00" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
            <motion.path d="M12 27l10 10 19-21" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.25, duration: 0.4 }} />
          </svg>
        </motion.span>
      </div>
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="w-full">
        <h2 className="mt-8 font-display text-2xl font-extrabold">Payment successful</h2>
        <p className="gold-text mt-3 font-display text-4xl font-extrabold tabular-nums">+{num(coins)}</p>
        <p className="mt-1 text-sm text-sage">coins added to your wallet{balance !== undefined && ` · balance ${num(balance)}`}</p>
        <Link href="/play" className="btn-gold mt-8 w-full !rounded-full text-base">
          Play now
        </Link>
        <button type="button" className="btn-line mt-3 w-full !rounded-full" onClick={onClose}>
          Done
        </button>
      </motion.div>
    </motion.div>
  );
}
