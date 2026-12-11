"use client";

import type { Me } from "@shop/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText } from "@/lib/forms";
import { MeContext } from "./me-context";
import { Nav } from "./nav";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .request<Me>("/me")
      .then((m) => {
        if (m.mustChangePassword || m.totpRequired || m.consentRequired) router.push("/onboarding");
        else setMe(m);
      })
      .catch((e: unknown) => setError(messageOf(e)));
  }, [router]);

  async function logout() {
    try {
      await post("/auth/logout");
      router.push("/login");
    } catch (e) {
      setError(messageOf(e));
    }
  }

  if (!me) return <main className="p-8">{error ? <ErrorText message={error} /> : "Loading…"}</main>;

  return (
    <MeContext.Provider value={me}>
      <div className="min-h-dvh lg:flex">
        <Nav me={me} onLogout={logout} />
        <main className="mx-auto w-full max-w-6xl min-w-0 space-y-5 px-4 py-6 sm:px-8 sm:py-8">
          <ErrorText message={error} />
          {me.role === "STAFF" ? <p className="card">Please use the Shop Tasks phone app.</p> : children}
        </main>
      </div>
    </MeContext.Provider>
  );
}
