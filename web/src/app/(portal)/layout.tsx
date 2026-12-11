"use client";

import type { Me } from "@shop/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText } from "@/lib/forms";
import { MeContext } from "./me-context";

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
      <header className="border-b border-slate-200 bg-white">
        <nav aria-label="Portal" className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm">
          <strong>Shop Tasks</strong>
          {me.role !== "STAFF" && (
            <>
              <Link href="/sites">Sites</Link>
              <Link href="/users">People</Link>
              <Link href="/task-types">Task types</Link>
              <Link href="/tasks">New task</Link>
              <Link href="/board">Board</Link>
              <Link href="/review">Review</Link>
              <Link href="/deliveries">Deliveries</Link>
              <Link href="/transfers">Transfers</Link>
              <Link href="/spot-checks">Spot checks</Link>
              <Link href="/leave">Leave</Link>
              <Link href="/rankings">Rankings</Link>
              <Link href="/rewards">Rewards</Link>
              <Link href="/challenges">Challenges</Link>
              <Link href="/tickets">Tickets</Link>
              <Link href="/export">Export</Link>
            </>
          )}
          {me.role === "ADMIN" && <Link href="/import">Import</Link>}
          {me.role === "ADMIN" && <Link href="/automation">Automation</Link>}
          {me.role === "ADMIN" && <Link href="/api-keys">API keys</Link>}
          {me.role === "ADMIN" && <Link href="/billing">Billing</Link>}
          <span className="ml-auto text-slate-600">{me.name}</span>
          <button className="btn-light" onClick={logout}>
            Log out
          </button>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">
        <ErrorText message={error} />
        {me.role === "STAFF" ? <p className="card">Please use the Shop Tasks phone app.</p> : children}
      </main>
    </MeContext.Provider>
  );
}
