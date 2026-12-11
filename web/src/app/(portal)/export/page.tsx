"use client";

import { addDays, istDate } from "@shop/shared";
import { useState } from "react";
import { inApp, saveFile, tokenFromApp } from "@/lib/app-bridge";
import { messageOf } from "@/lib/client";
import { ErrorText, Field } from "@/lib/forms";
import { useMe } from "../me-context";

const LISTS = [
  { id: "runs", label: "Task runs", adminOnly: false },
  { id: "tickets", label: "Tickets", adminOnly: false },
  { id: "shifts", label: "Shifts", adminOnly: false },
  { id: "users", label: "People", adminOnly: false },
  { id: "bills", label: "Bills", adminOnly: true },
] as const;

export default function ExportPage() {
  const me = useMe();
  const today = istDate(new Date());
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [error, setError] = useState("");

  async function download(list: string) {
    setError("");
    try {
      const token = inApp() ? await tokenFromApp() : null;
      const res = await fetch(`/api/v1/export/${list}?from=${from}&to=${to}`, token ? { headers: { authorization: `Bearer ${token}` } } : undefined);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? "Could not export");
        return;
      }
      await saveFile(`${list}-${from}-to-${to}.csv`, await res.blob());
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Export to CSV</h1>
      <div className="card space-y-3">
        <div className="flex flex-wrap gap-3">
          <Field label="From">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <p className="text-sm text-muted">At most 92 days and 10,000 rows. Excel opens the file directly.</p>
        <div className="flex flex-wrap gap-2">
          {LISTS.filter((l) => !l.adminOnly || me.role === "ADMIN").map((l) => (
            <button key={l.id} className="btn-light" onClick={() => download(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <ErrorText message={error} />
    </>
  );
}
