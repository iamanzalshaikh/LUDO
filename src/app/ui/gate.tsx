"use client";

import { AnimatePresence } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../lib/store";
import Splash from "./splash";

const SPLASH_MS = 1800;

/** Shows the splash once per visit and sends new players to the intro before any screen loads. */
export default function Gate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [hydrated, setHydrated] = useState(false);
  const [splash, setSplash] = useState(false);
  const signedIn = useSession((s) => Boolean(s.tokens));

  useEffect(() => {
    setHydrated(true);
    // Only when the app is opened on home, so a refresh in the middle of a game goes straight back to it.
    if (path !== "/" || sessionStorage.getItem("ludo.splash")) return;
    setSplash(true);
    // Runs once, when the app opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeSplash = useCallback(() => {
    sessionStorage.setItem("ludo.splash", "1");
    setSplash(false);
  }, []);

  useEffect(() => {
    if (!hydrated || splash || signedIn) return;
    const session = useSession.getState();
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) session.setReferralCode(ref);
    router.replace(session.onboarded ? "/login" : "/welcome");
  }, [hydrated, splash, signedIn, router]);

  return (
    <>
      {hydrated && signedIn ? children : <div className="flex-1" />}
      <AnimatePresence>{splash && <Splash ms={SPLASH_MS} onDone={closeSplash} />}</AnimatePresence>
    </>
  );
}
