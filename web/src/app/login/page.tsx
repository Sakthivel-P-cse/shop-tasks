"use client";

import { ApiError } from "@shop/shared";
import { Droplet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { messageOf, post } from "@/lib/client";
import { Water } from "@/components/water";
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
      router.push("/board");
    } catch (err) {
      if (err instanceof ApiError && err.code === "TOTP_REQUIRED") setNeedsCode(true);
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="glass-board m-3 flex flex-col justify-between gap-10 rounded-[2rem] p-8 text-white sm:p-14">
        <Water level={0.45} />
        <strong className="relative flex items-center gap-3 self-start text-2xl font-extrabold">
          <span className="grid size-12 place-items-center rounded-2xl bg-linear-to-br from-cyan-400 to-blue-700 shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]">
            <Droplet aria-hidden className="size-6 fill-white/40" />
          </span>
          Shop Tasks
        </strong>
        <p className="relative max-w-md text-4xl leading-tight font-extrabold text-balance sm:text-6xl">
          Every task, done on time, with proof.
        </p>
        <ol aria-hidden className="relative flex items-center">
          {["bg-emerald-400", "bg-emerald-400", "bg-emerald-400", "bg-marigold", "bg-white/30", "bg-white/30"].map((tone, i) => (
            <li key={i} className="relative flex h-8 flex-1 items-center justify-center before:absolute before:inset-x-0 before:h-1 before:bg-white/25">
              <span className={`stop relative size-5 rounded-full ring-4 ring-white/30 ${tone}`} style={{ animationDelay: `${i * 90}ms` }} />
            </li>
          ))}
        </ol>
      </section>
      <div className="flex items-center justify-center px-4 py-10">
        <form onSubmit={submit} className="card w-full max-w-sm space-y-4 sm:p-7">
          <h1>Log in</h1>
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
      </div>
    </main>
  );
}
