"use client";

import { dateSchema, istDate, type PublicRun, type PublicUser } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { DayBoard, StatusBadge, TimePlate } from "@/components/day";
import { useMe } from "../me-context";

interface Notification {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export default function BoardPage() {
  const me = useMe();
  const [date, setDate] = useState(() => istDate(new Date()));
  const [board, setBoard] = useState<{ date: string; runs: PublicRun[] } | null>(null);
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loadingError, setLoadingError] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    void api.request<PublicUser[]>("/users").then(setPeople).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void api.request<Notification[]>("/notifications", { signal: controller.signal })
      .then(setNotifications)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!dateSchema.safeParse(date).success) return;
    const controller = new AbortController();
    void api.request<PublicRun[]>(`/runs?view=board&date=${date}`, { signal: controller.signal })
      .then((runs) => {
        if (!controller.signal.aborted) setBoard({ date, runs });
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setLoadingError(messageOf(e));
      });
    return () => controller.abort();
  }, [date, refresh]);

  async function reassign(e: React.FormEvent<HTMLFormElement>, run: PublicRun) {
    const { userId } = formValues(e);
    setError("");
    setResult("");
    setMoving(run.id);
    try {
      const updated = await post<PublicRun>(`/runs/${run.id}/reassign`, { userId });
      setBoard((current) => current && { ...current, runs: current.runs.map((row) => row.id === updated.id ? updated : row) });
      setResult(`Reassigned ${run.task.title}.`);
      setLoadingError("");
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setMoving(null);
    }
  }

  async function nudge(run: PublicRun) {
    setError("");
    setResult("");
    try {
      await post(`/runs/${run.id}/nudge`);
      setResult(`Reminded ${run.assignee?.name ?? "them"} about ${run.task.title}.`);
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const groups = new Map<string | null, PublicRun[]>();
  const runs = board?.date === date ? board.runs : undefined;
  for (const run of runs ?? []) {
    const group = groups.get(run.assigneeId);
    if (group) group.push(run);
    else groups.set(run.assigneeId, [run]);
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1>Task board</h1>
        <div className="flex items-end gap-2">
          <Field label="Date (IST)">
            <input className="input" type="date" value={date} onChange={(e) => {
              setDate(e.target.value);
              setLoadingError("");
              setResult("");
            }} />
          </Field>
          <button className="btn-light" onClick={() => {
            setLoadingError("");
            setRefresh((value) => value + 1);
          }}>Refresh</button>
        </div>
      </div>
      <ErrorText message={error || loadingError} />
      {result && <p role="status" className="card text-sm">{result}</p>}
      {!date && <p className="card">Choose a date to see its runs.</p>}
      {date && !runs && !loadingError && <p role="status">Loading runs…</p>}
      {runs?.length === 0 && <p className="card">No task runs for this date.</p>}
      {runs && runs.length > 0 && <DayBoard runs={runs} />}
      {[...groups].map(([assigneeId, group]) => {
        const assignee = group[0].assignee;
        return (
          <section className="card space-y-2" key={assigneeId ?? "unassigned"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{assignee?.name ?? "Unassigned"}</h2>
              {assignee && <a className="btn-light" href={`tel:${assignee.phone}`} aria-label={`Call ${assignee.name}`}>Call</a>}
            </div>
            <ul className="divide-y divide-line">
              {group.map((run) => {
                const canReassign = me.role === "ADMIN" || !run.assigneeId || people.some(
                  (person) => person.id === run.assigneeId && person.role === "STAFF" && person.siteId === run.siteId,
                );
                const eligible = people.filter((person) =>
                  person.active && person.siteId === run.siteId && person.id !== run.assigneeId &&
                  (me.role === "ADMIN" || person.role === "STAFF"),
                );
                return (
                  <li key={run.id} className="flex gap-4 py-4 text-sm">
                    <TimePlate run={run} />
                    <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-bold">
                          {run.task.title}
                          {run.task.automatic && <span className="ml-2 text-xs font-medium text-muted">Automatic</span>}
                        </p>
                        <p className="text-muted">{run.site.name}</p>
                      </div>
                      <StatusBadge status={run.status} />
                    </div>
                    {run.reason && <p className="text-muted">{run.reason}</p>}
                    {["PENDING", "IN_PROGRESS", "OVERDUE"].includes(run.status) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {run.assigneeId && (
                          <button className="btn-light" type="button" onClick={() => nudge(run)}>
                            Nudge
                          </button>
                        )}
                        {canReassign && eligible.length > 0 && (
                          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => reassign(e, run)}>
                            <select className="input !w-56" name="userId" aria-label={`Reassign ${run.task.title} to`} defaultValue="" required disabled={moving !== null}>
                              <option value="">Reassign to…</option>
                              {eligible.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                            </select>
                            <button className="btn-light" disabled={moving !== null}>
                              {moving === run.id ? "Reassigning…" : "Reassign"}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {notifications.length > 0 && (
        <section className="card space-y-2" aria-labelledby="notifications-heading">
          <h2 id="notifications-heading" className="font-semibold">Notifications</h2>
          <ul className="max-h-60 space-y-2 overflow-auto text-sm" tabIndex={0} aria-label="Recent notifications">
            {notifications.map((notice) => (
              <li key={notice.id} className="border-b border-line pb-2">
                <p><strong>{notice.title}</strong> · <time dateTime={notice.createdAt}>
                  {new Date(notice.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                </time></p>
                <p>{notice.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
