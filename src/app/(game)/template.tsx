"use client";

import { motion } from "framer-motion";
import { usePathname } from "next/navigation";

/** Every screen slides up into place when you navigate to it. */
export default function Transition({ children }: { children: React.ReactNode }) {
  // Chat fills the screen exactly, so its message box stays at the bottom.
  const chat = usePathname().startsWith("/chat");
  return (
    <motion.div className={chat ? "flex h-full flex-col" : "min-h-full"} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}
