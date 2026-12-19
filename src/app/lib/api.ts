"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession, type Tokens } from "./store";

// Empty on the web (same origin). The Capacitor build sets it to the deployed server.
export const BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "") + "/api/v1";

export class RequestError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function newKey() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function send(method: string, path: string, body?: unknown, token?: string, key?: string) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(data?.error?.code ?? "CONFLICT", data?.error?.message ?? "Could not reach the server");
  return data;
}

let signingIn: Promise<Tokens> | null = null;

/** Refreshes the session. Shared so parallel calls run it once. */
function signIn() {
  signingIn ??= (async () => {
    const session = useSession.getState();
    if (session.tokens) {
      try {
        const next: Tokens = await send("POST", "/auth/refresh", { refresh_token: session.tokens.refresh_token });
        session.setTokens(next);
        return next;
      } catch (error) {
        if (!(error instanceof RequestError) || error.code !== "UNAUTHENTICATED") throw error;
      }
    }
    if (session.mode === "email" || (!session.mode && !session.tokens)) {
      session.signOut();
      window.location.replace("/login");
      throw new RequestError("UNAUTHENTICATED", "Please sign in again");
    }
    return enterGuest();
  })().finally(() => {
    signingIn = null;
  });
  return signingIn;
}

async function enter(path: string, body: Record<string, string>, mode: "guest" | "email") {
  const session = useSession.getState();
  const next: Tokens = await send("POST", path, { ...body, device_id: session.getDeviceId() });
  session.setTokens(next);
  session.setMode(mode);
  return next;
}

export const enterGuest = () => enter("/auth/guest", {}, "guest");
export const logIn = (email: string, password: string) => enter("/auth/login", { email, password }, "email");
export const register = (email: string, password: string, display_name: string) => enter("/auth/register", { email, password, display_name }, "email");

/** True when the access token is about to lapse, so it is renewed before a request is wasted on it. */
function expired(token: string) {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.exp * 1000 < Date.now() + 20_000;
  } catch {
    return false;
  }
}

export async function api<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, key?: string): Promise<T> {
  let current = useSession.getState().tokens;
  if (!current || expired(current.access_token)) current = await signIn();
  try {
    return await send(method, path, body, current.access_token, key);
  } catch (error) {
    if (!(error instanceof RequestError) || error.code !== "UNAUTHENTICATED") throw error;
    current = await signIn();
    return send(method, path, body, current.access_token, key);
  }
}

/** GET with caching. The path is the query key, so screens share the same data. */
export function useApi<T>(path: string, refetchInterval?: number) {
  const query = useQuery({ queryKey: [path], queryFn: () => api<T>("GET", path), refetchInterval });
  return { data: query.data, error: query.error?.message ?? "" };
}
