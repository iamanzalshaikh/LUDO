"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type Role = "super_admin" | "finance" | "support" | "content";
type Session = { token: string; email: string; role: Role | ""; signIn: (token: string, email: string, role: Role) => void; signOut: () => void };

/** Kept in sessionStorage so closing the tab signs the admin out. */
export const useAdmin = create<Session>()(
  persist(
    (set) => ({
      token: "",
      email: "",
      role: "",
      signIn: (token, email, role) => set({ token, email, role }),
      signOut: () => set({ token: "", email: "", role: "" }),
    }),
    { name: "ludo.admin", storage: createJSONStorage(() => sessionStorage) },
  ),
);

export class AdminError extends Error {
  constructor(
    message: string,
    public status: number,
    public details: unknown = null,
  ) {
    super(message);
  }
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

export async function adminFetch(method: string, path: string, body?: unknown, key?: string) {
  const { token } = useAdmin.getState();
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 401 && token) useAdmin.getState().signOut();
    throw new AdminError(data?.error?.message ?? "Could not reach the server", response.status, data?.error?.details);
  }
  return response;
}

export async function adminApi<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  return (await adminFetch(method, path, body, key)).json();
}

export const useAdminQuery = <T>(path: string, refetchInterval?: number) => useQuery({ queryKey: ["admin", path], queryFn: () => adminApi<T>("GET", path), refetchInterval });

/** A write that refreshes every admin list when it finishes. */
export function useAdminMutation<V = void>(fn: (value: V) => Promise<unknown>, done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => done?.(),
    onSettled: () => client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
