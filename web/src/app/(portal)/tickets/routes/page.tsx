"use client";

import type { PublicUser } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field } from "@/lib/forms";

const CATEGORIES = ["EQUIPMENT", "IT_BILLING", "STOCK", "HR", "CUSTOMER_COMPLAINT", "TASK_DISPUTE"];
interface Route { category: string; siteId: string | null; assigneeId: string }

export default function TicketRoutesPage() {
  const [routes, setRoutes] = useState<Route[]>([]);
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [siteId, setSiteId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      Promise.all([api.request<Route[]>("/ticket-routes"), api.request<PublicUser[]>("/users"), api.request<{ id: string; name: string }[]>("/sites")])
        .then(([r, u, s]) => {
          setRoutes(r);
          setPeople(u.filter((p) => p.active));
          setSites(s);
        })
        .catch((e: unknown) => setError(messageOf(e))),
    [],
  );
  useEffect(() => void load(), [load]);

  async function set(category: string, assigneeId: string) {
    setError("");
    try {
      await post("/ticket-routes", { category, siteId: siteId || null, assigneeId: assigneeId || null });
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Who handles what</h1>
      <ErrorText message={error} />
      <div className="card space-y-3">
        <Field label="Rules for">
          <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {CATEGORIES.map((c) => (
          <Field key={c} label={c.replaceAll("_", " ").toLowerCase()}>
            <select
              className="input"
              value={routes.find((r) => r.category === c && r.siteId === (siteId || null))?.assigneeId ?? ""}
              onChange={(e) => set(c, e.target.value)}
            >
              <option value="">{siteId ? "Use the all-sites rule" : "An admin"}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.toLowerCase()})</option>)}
            </select>
          </Field>
        ))}
      </div>
    </>
  );
}
