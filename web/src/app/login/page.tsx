"use client";

import { ApiError } from "@shop/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";

export default function LoginPage() {
  const router = useRouter();
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const v = formValues(e);
    setBusy(true);
    setError("");
    try {
      await post("/auth/login", { phone: v.phone, password: v.password, totp: v.totp || undefined, client: "WEB" });
      router.push("/sites");
    } catch (err) {
      if (err instanceof ApiError && err.code === "TOTP_REQUIRED") setNeedsCode(true);
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-xl font-semibold">Shop Tasks</h1>
        <Field label="Phone number">
          <input name="phone" className="input" inputMode="tel" autoComplete="username" required />
        </Field>
        <Field label="Password">
          <input name="password" type="password" className="input" autoComplete="current-password" required />
        </Field>
        {needsCode && (
          <Field label="Code from your authenticator app">
            <input name="totp" className="input" inputMode="numeric" autoComplete="one-time-code" autoFocus required />
          </Field>
        )}
        <ErrorText message={error} />
        <button className="btn w-full" disabled={busy}>
          Log in
        </button>
      </form>
    </main>
  );
}
