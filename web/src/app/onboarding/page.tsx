"use client";

import { CONSENT_TEXT, type Me } from "@shop/shared";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";

export default function OnboardingPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [totp, setTotp] = useState<{ secret: string; qr: string } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await api.request<Me>("/me");
      if (!next.mustChangePassword && !next.totpRequired && !next.consentRequired) router.push("/sites");
      else setMe(next);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [router]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function startTotp() {
    setError("");
    try {
      const { secret, uri } = await post<{ secret: string; uri: string }>("/auth/totp/setup");
      setTotp({ secret, qr: await QRCode.toDataURL(uri) });
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <main className="mx-auto mt-16 max-w-md px-4">
      <div className="card space-y-4">
        {!me && <p>Loading…</p>}

        {me?.mustChangePassword && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              const v = formValues(e);
              void run(() => post("/auth/change-password", v));
            }}
          >
            <h1 className="text-lg font-semibold">Choose a new password</h1>
            <Field label="Current password">
              <input name="currentPassword" type="password" className="input" required />
            </Field>
            <Field label="New password (at least 8 characters)">
              <input name="newPassword" type="password" className="input" minLength={8} required />
            </Field>
            <button className="btn">Save password</button>
          </form>
        )}

        {me && !me.mustChangePassword && me.totpRequired && (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold">Set up two-step login</h1>
            {!totp ? (
              <button className="btn" onClick={startTotp}>
                Show QR code
              </button>
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  const v = formValues(e);
                  void run(() => post("/auth/totp/confirm", v));
                }}
              >
                <p className="text-sm">Scan this with an authenticator app, or type the key.</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimise */}
                <img src={totp.qr} alt="QR code for two-step login" width={200} height={200} />
                <code className="block break-all text-sm">{totp.secret}</code>
                <Field label="6-digit code">
                  <input name="code" className="input" inputMode="numeric" required />
                </Field>
                <button className="btn">Turn on</button>
              </form>
            )}
          </div>
        )}

        {me && !me.mustChangePassword && !me.totpRequired && me.consentRequired && (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold">Location notice</h1>
            <p className="text-sm">{CONSENT_TEXT}</p>
            <button className="btn" onClick={() => run(() => post("/me/consent"))}>
              I agree
            </button>
          </div>
        )}
        <ErrorText message={error} />
      </div>
    </main>
  );
}
