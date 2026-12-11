"use client";

import { spotCheckSettingSchema } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText } from "@/lib/forms";

interface Row {
  siteId: string;
  siteName: string;
  enabled: boolean;
  perWeek: number;
  minutes: number;
}

/** Surprise photo checks, per site. Off until switched on. Between 10:00 and 18:00 IST. */
export default function SpotChecksPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    void api.request<Row[]>("/spot-checks").then(setRows).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  function update(siteId: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.siteId === siteId ? { ...row, ...patch } : row)));
  }

  async function save(row: Row) {
    setError("");
    setSaved("");
    const draft = spotCheckSettingSchema.safeParse({ enabled: row.enabled, perWeek: row.perWeek, minutes: row.minutes });
    if (!draft.success) {
      setError(draft.error.issues[0].message);
      return;
    }
    try {
      await api.request(`/spot-checks/${row.siteId}`, { method: "PUT", body: JSON.stringify(draft.data) });
      setSaved(`Saved for ${row.siteName}.`);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Spot checks</h1>
      <ErrorText message={error} />
      {saved && <p role="status" className="card text-sm">{saved}</p>}
      {rows.map((row) => (
        <div key={row.siteId} className="card flex flex-wrap items-center gap-4 text-sm">
          <span className="w-40 font-medium">{row.siteName}</span>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={row.enabled} onChange={(e) => update(row.siteId, { enabled: e.target.checked })} />
            On
          </label>
          <label className="flex items-center gap-2">
            Per person per week
            <input className="input w-20" type="number" min={0} max={7} value={row.perWeek} onChange={(e) => update(row.siteId, { perWeek: Number(e.target.value) })} />
          </label>
          <label className="flex items-center gap-2">
            Minutes to respond
            <input className="input w-24" type="number" min={5} max={120} value={row.minutes} onChange={(e) => update(row.siteId, { minutes: Number(e.target.value) })} />
          </label>
          <button className="btn" onClick={() => save(row)}>Save</button>
        </div>
      ))}
    </>
  );
}
