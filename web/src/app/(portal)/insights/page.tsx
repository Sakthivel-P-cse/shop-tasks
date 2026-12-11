"use client";

import type { Insights } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText } from "@/lib/forms";

export default function InsightsPage() {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.request<Insights>("/insights").then(setData).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  return (
    <>
      <h1 className="text-xl font-semibold">Insights</h1>
      <ErrorText message={error} />
      {!data && !error && <p role="status">Loading…</p>}
      {data && (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <section className="card lg:col-span-2">
            <h2 className="mb-2 font-semibold">Today by branch</h2>
            {data.sites.length ? (
              <table className="w-full text-sm">
                <thead className="text-left text-muted">
                  <tr><th className="py-1">Branch</th><th>Done</th><th>Late</th><th>Flagged</th></tr>
                </thead>
                <tbody>
                  {data.sites.map((s) => (
                    <tr key={s.name}>
                      <td className="py-1 font-medium">{s.name}</td>
                      <td>{s.done} of {s.total}</td>
                      <td>{s.late}</td>
                      <td>{s.flagged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-sm text-muted">No tasks today.</p>}
          </section>
          <section className="card text-sm">
            <h2 className="mb-2 text-base font-semibold">Often late (last 7 days)</h2>
            {data.oftenLate.length ? (
              <ul className="space-y-1">
                {data.oftenLate.map((t) => (
                  <li key={`${t.site}:${t.title}`}><strong>{t.title}</strong> at {t.site}: late {t.times} times</li>
                ))}
              </ul>
            ) : <p className="text-muted">Nothing keeps slipping.</p>}
          </section>
          {data.quickApprovals.length > 0 && (
            <section className="card text-sm">
              <h2 className="mb-2 text-base font-semibold">Approved without time to check (last 7 days)</h2>
              <ul className="space-y-1">
                {data.quickApprovals.map((q) => (
                  <li key={`${q.reviewer}:${q.person}`}>{q.reviewer} approved {q.person} within 15 seconds, {q.times} times</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
