"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { preload } from "react-dom";
import { useSession } from "../lib/store";
import Brand from "../ui/brand";
import Frame from "../ui/frame";

const SLIDES = [
  { art: "/art/board.jpg", top: "Play Classic", bottom: "Ludo", text: "Real-time matches for two to four players. Roll, race and capture." },
  { art: "/art/rewards.jpg", top: "Win Rewards", bottom: "Daily", text: "Complete streaks, play matches, and earn coins and bonuses." },
  { art: "/art/friends.jpg", top: "Play with", bottom: "Friends", text: "Add your friends, chat with them, and compete together." },
];

export default function Welcome() {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];
  const last = index === SLIDES.length - 1;
  // All three pictures are fetched at once, so swiping never shows a blank one.
  SLIDES.forEach((s) => preload(s.art, { as: "image" }));
  const finish = () => {
    useSession.getState().setOnboarded();
    router.replace("/login");
  };

  return (
    <Frame>
      {/* Gold ribbons behind the artwork, as in the design. */}
      <svg aria-hidden viewBox="0 0 430 900" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" fill="none">
        <path d="M-20 170C60 90 90 40 110 -20M-30 560C90 470 130 330 300 260S440 170 460 130M-20 880C120 850 330 760 450 590" stroke="url(#ribbon)" strokeWidth="1.5" />
        <defs>
          <linearGradient id="ribbon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f2b931" stopOpacity="0" />
            <stop offset="0.5" stopColor="#ffdd7a" stopOpacity="0.55" />
            <stop offset="1" stopColor="#f2b931" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>
      <div className="relative flex min-h-0 flex-1 flex-col px-7 pb-[max(env(safe-area-inset-bottom),1.75rem)] pt-[max(env(safe-area-inset-top),1rem)]">
        <button type="button" onClick={finish} className="self-end py-1 text-sm font-bold text-gold-2">
          Skip
        </button>
        <Brand />
        <AnimatePresence mode="wait">
          <motion.div
            key={index}
            className="flex min-h-0 flex-1 flex-col items-center justify-center text-center"
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -60 }}
            transition={{ duration: 0.25 }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60 && !last) setIndex(index + 1);
              if (info.offset.x > 60 && index > 0) setIndex(index - 1);
            }}
          >
            <motion.img
              src={slide.art}
              alt=""
              draggable={false}
              className="min-h-0 w-[115%] max-w-none shrink object-contain [mask-image:radial-gradient(closest-side,#000_78%,transparent)] [max-height:56%]"
              animate={{ y: [0, -10, 0] }}
              transition={{ repeat: Infinity, duration: 3.2, ease: "easeInOut" }}
            />
            <h1 className="mt-6 font-display text-[28px] font-extrabold leading-tight">
              {slide.top}
              <span className="gold-text block">{slide.bottom}</span>
            </h1>
            <p className="mt-3 max-w-[18rem] text-sm leading-relaxed text-sage">{slide.text}</p>
          </motion.div>
        </AnimatePresence>
        <div className="mb-6 flex justify-center gap-3">
          {SLIDES.map((s, i) => (
            <button key={s.top} type="button" aria-label={`Slide ${i + 1}`} onClick={() => setIndex(i)} className={`h-2.5 rounded-full transition-all ${i === index ? "w-6 bg-gold" : "w-2.5 bg-white/20"}`} />
          ))}
        </div>
        <button type="button" className="btn-gold !min-h-14 w-full !rounded-full text-base" onClick={() => (last ? finish() : setIndex(index + 1))}>
          {last ? "Get Started" : "Next"} <ArrowRight className="h-5 w-5" />
        </button>
      </div>
    </Frame>
  );
}
