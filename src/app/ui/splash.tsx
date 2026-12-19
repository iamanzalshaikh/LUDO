"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";

/**
 * The launch artwork, filling any screen shape, with a live loading bar over the painted one.
 * The countdown starts only once the picture is on screen.
 */
export default function Splash({ ms, onDone }: { ms: number; onDone: () => void }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // A very slow connection must not leave the player stuck here.
    const timer = setTimeout(onDone, ready ? ms : 6000);
    return () => clearTimeout(timer);
  }, [ready, ms, onDone]);

  return (
    <motion.div className="absolute inset-0 z-50 overflow-hidden bg-[#04231a] [container-type:size]" exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
      {/* Sized like CSS "cover", so the bar stays on top of the painted one on every phone. */}
      <div className={`absolute left-1/2 top-1/2 w-[max(100cqw,56.28cqh)] -translate-x-1/2 -translate-y-1/2 transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`} style={{ aspectRatio: "941 / 1672" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/art/splash.jpg"
          alt="Ludo Royale. Play, compete, win."
          className="h-full w-full"
          ref={(img) => {
            if (img?.complete) setReady(true);
          }}
          onLoad={() => setReady(true)}
        />
        <div className="absolute left-[20.6%] top-[82.9%] h-[2.1%] w-[58.9%] overflow-hidden rounded-full bg-[#173a2c] ring-1 ring-white/25">
          {ready && <motion.div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-2" initial={{ width: "8%" }} animate={{ width: "100%" }} transition={{ duration: ms / 1000, ease: "easeInOut" }} />}
        </div>
      </div>
    </motion.div>
  );
}
