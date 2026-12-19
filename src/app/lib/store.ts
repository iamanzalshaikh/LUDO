"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type Tokens = { access_token: string; refresh_token: string };

type Session = {
  deviceId: string;
  tokens: Tokens | null;
  referralCode: string;
  /** How this player came in. Guests are signed back in silently; email accounts must log in again. */
  mode: "guest" | "email" | null;
  onboarded: boolean;
  setMode: (mode: "guest" | "email") => void;
  setOnboarded: () => void;
  signOut: () => void;
  setTokens: (tokens: Tokens) => void;
  setReferralCode: (code: string) => void;
  getDeviceId: () => string;
};

/** Client-only state, kept in localStorage. Server data lives in TanStack Query. */
export const useSession = create<Session>()(
  persist(
    (set, get) => ({
      deviceId: "",
      tokens: null,
      referralCode: "",
      mode: null,
      onboarded: false,
      setMode: (mode) => set({ mode }),
      setOnboarded: () => set({ onboarded: true }),
      // A new device id, so the next guest is a different player from the one signing out.
      signOut: () => set({ tokens: null, mode: null, deviceId: "" }),
      setTokens: ({ access_token, refresh_token }) => set({ tokens: { access_token, refresh_token } }),
      setReferralCode: (referralCode) => set({ referralCode }),
      getDeviceId: () => {
        let id = get().deviceId;
        if (!id) {
          // randomUUID needs HTTPS; getRandomValues also works when testing from a phone over plain HTTP.
          id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
          set({ deviceId: id });
        }
        return id;
      },
    }),
    { name: "ludo.session", storage: createJSONStorage(() => localStorage) },
  ),
);
