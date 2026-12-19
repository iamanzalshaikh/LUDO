"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { adminApi, useAdmin, type Role } from "@/components/admin/api";
import { Field, FormError, Input, Submit } from "@/components/admin/form";
import Logo from "@/components/ui/Logo";

type Reply = { access_token: string; role: Role };

export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const login = useMutation({
    mutationFn: () => adminApi<Reply>("POST", "/admin/auth/login", { email, password }),
    onSuccess: (reply) => {
      useAdmin.getState().signIn(reply.access_token, email.toLowerCase(), reply.role);
      router.replace("/admin");
    },
  });

  return (
    <div className="grid h-full place-items-center overflow-y-auto bg-[radial-gradient(90%_60%_at_50%_0%,#ffefbf,transparent_70%)] p-5">
      <form
        className="card w-full max-w-sm p-7"
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate();
        }}
      >
        <Logo />
        <h1 className="mt-6 text-xl font-extrabold tracking-tight">Admin sign in</h1>
        <p className="mb-5 mt-1 text-sm text-slate-500">For staff of Ludo Royale only.</p>
        <div className="space-y-4">
          <Field label="Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          </Field>
          <Field label="Password">
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </Field>
          <FormError error={login.error} />
          <Submit pending={login.isPending}>Sign in</Submit>
        </div>
      </form>
    </div>
  );
}
