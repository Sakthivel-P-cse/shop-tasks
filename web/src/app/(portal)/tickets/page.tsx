"use client";

import type { PublicTicket } from "@shop/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

export const label = (v: string) => v.replaceAll("_", " ").toLowerCase();
const CATEGORIES = ["EQUIPMENT", "IT_BILLING", "STOCK", "HR", "CUSTOMER_COMPLAINT"];

export default function TicketsPage() {
  const me = useMe();
  const [tickets, setTickets] = useState<PublicTicket[] | null>(null);
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(
    () => api.request<PublicTicket[]>("/tickets").then(setTickets).catch((e: unknown) => setError(messageOf(e))),
    [],
  );
  useEffect(() => {
    void load();
    if (me.role === "ADMIN") void api.request<{ id: string; name: string }[]>("/sites").then(setSites).catch(() => {});
  }, [load, me.role]);

  async function raise(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const v = formValues(e);
    setError("");
    try {
      await post("/tickets", { category: v.category, priority: v.priority, description: v.description, siteId: v.siteId || undefined });
      form.reset();
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Tickets</h1>
        {me.role === "ADMIN" && <Link className="btn-light" href="/tickets/routes">Who handles what</Link>}
      </div>
      <ErrorText message={error} />
      <form onSubmit={raise} className="card grid gap-3 sm:grid-cols-2">
        <Field label="Category">
          <select name="category" className="input">
            {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        </Field>
        <Field label="Priority">
          <select name="priority" className="input" defaultValue="MEDIUM">
            <option value="HIGH">high</option>
            <option value="MEDIUM">medium</option>
            <option value="LOW">low</option>
          </select>
        </Field>
        {me.role === "ADMIN" && (
          <Field label="Site">
            <select name="siteId" className="input" required>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        )}
        <div className="sm:col-span-2">
          <Field label="What is the problem?">
            <textarea name="description" className="input" required maxLength={2000} />
          </Field>
        </div>
        <button className="btn">Raise ticket</button>
      </form>
      {tickets?.length === 0 && <p className="card">No tickets.</p>}
      <ul className="space-y-2">
        {tickets?.map((t) => (
          <li key={t.id} className="card text-sm">
            <Link className="font-medium text-blue-700 underline" href={`/tickets/${t.id}`}>{t.description.slice(0, 100)}</Link>
            <p className="text-slate-600">
              {t.site.name} · {label(t.category)} · {t.priority.toLowerCase()} · {label(t.status)} · with {t.assignee?.name ?? "nobody"}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
