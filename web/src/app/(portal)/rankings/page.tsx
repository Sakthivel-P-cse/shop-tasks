"use client";

import type { PublicUser, Rankings } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText } from "@/lib/forms";

interface TaskTypeOption {
  id: string;
  name: string;
}

const podium = ["bg-amber-100 font-semibold", "bg-slate-200 font-semibold", "bg-orange-100 font-semibold"];

export default function RankingsPage() {
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [taskTypeId, setTaskTypeId] = useState("");
  const [view, setView] = useState<"people" | "sites">("people");
  const [taskTypes, setTaskTypes] = useState<TaskTypeOption[]>([]);
  const [rankings, setRankings] = useState<Rankings | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.request<TaskTypeOption[]>("/task-types").then(setTaskTypes).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  const load = useCallback(() => {
    const query = new URLSearchParams({ period, ...(taskTypeId && { taskTypeId }) });
    return api.request<Rankings>(`/rankings?${query}`).then(setRankings).catch((e: unknown) => setError(messageOf(e)));
  }, [period, taskTypeId]);

  useEffect(() => void load(), [load]);

  const rows = view === "people" ? rankings?.people : rankings?.sites;

  return (
    <>
      <h1 className="text-xl font-semibold">Rankings</h1>
      <ErrorText message={error} />
      <div className="card flex flex-wrap gap-3 text-sm">
        <label className="space-x-2">
          <span>Period</span>
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value as "week" | "month")}>
            <option value="week">This week</option>
            <option value="month">This month</option>
          </select>
        </label>
        <label className="space-x-2">
          <span>Task type</span>
          <select className="input" value={taskTypeId} onChange={(e) => setTaskTypeId(e.target.value)}>
            <option value="">All task types</option>
            {taskTypes.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
        <div className="ml-auto space-x-2" role="tablist">
          <button role="tab" aria-selected={view === "people"} className={view === "people" ? "btn" : "btn-light"} onClick={() => setView("people")}>People</button>
          <button role="tab" aria-selected={view === "sites"} className={view === "sites" ? "btn" : "btn-light"} onClick={() => setView("sites")}>Sites</button>
        </div>
      </div>
      <div className="card">
        {!rankings ? (
          <p>Loading…</p>
        ) : rows?.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="py-1">Rank</th>
                <th>{view === "people" ? "Name" : "Site"}</th>
                {view === "people" && <th>Site</th>}
                <th className="text-right">Score</th>
              </tr>
            </thead>
            <tbody>
              {view === "people"
                ? rankings.people.map((p) => (
                    <tr key={p.rank} className={p.rank <= 3 ? podium[p.rank - 1] : ""}>
                      <td className="py-1">{p.rank}</td>
                      <td>{p.name}</td>
                      <td>{p.site}</td>
                      <td className="text-right">{p.score}%</td>
                    </tr>
                  ))
                : rankings.sites.map((s) => (
                    <tr key={s.rank} className={s.rank <= 3 ? podium[s.rank - 1] : ""}>
                      <td className="py-1">{s.rank}</td>
                      <td>{s.name}</td>
                      <td className="text-right">{s.score}%</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-slate-600">Nobody has enough counted tasks yet. People need 10 to be ranked.</p>
        )}
      </div>
    </>
  );
}
