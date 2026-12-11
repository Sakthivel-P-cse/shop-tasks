"use client";

import { istDate, type PublicLeave } from "@shop/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

export default function LeavePage() {
  const me = useMe();
  const [requests, setRequests] = useState<PublicLeave[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  const load = useCallback(
    () => api.request<PublicLeave[]>("/leave").then(setRequests).catch((err: unknown) => setError(messageOf(err))),
    [],
  );
  useEffect(() => void load(), [load]);

  async function request(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const { fromDate, toDate } = formValues(e);
    setError("");
    setResult("");
    if (toDate < fromDate) {
      setError("The last day of leave must be on or after the first day.");
      return;
    }
    setBusy(true);
    try {
      await post("/leave", { fromDate, toDate });
      form.reset();
      setResult("Leave request sent.");
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, approve: boolean) {
    setError("");
    setResult("");
    setBusy(true);
    try {
      await post(`/leave/${id}`, { approve }, "PATCH");
      setResult(approve ? "Leave approved." : "Leave rejected.");
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const today = istDate(new Date());

  return (
    <>
      <h1 className="text-xl font-semibold">Leave</h1>
      <ErrorText message={error} />
      {result && <p role="status" className="card text-sm">{result}</p>}
      {me.role === "MANAGER" && (
        <form className="card space-y-3" onSubmit={request}>
          <h2 className="font-semibold">Request leave</h2>
          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
            <Field label="First day (IST)">
              <input className="input" name="fromDate" type="date" defaultValue={today} required />
            </Field>
            <Field label="Last day (IST)">
              <input className="input" name="toDate" type="date" defaultValue={today} required />
            </Field>
            <div className="sm:col-span-2"><button className="btn">Send leave request</button></div>
          </fieldset>
        </form>
      )}
      <section className="card space-y-3" aria-labelledby="leave-requests">
        <h2 id="leave-requests" className="font-semibold">Leave requests</h2>
        <p className="text-sm">After approving leave, use the <Link href="/board" className="text-blue-700 underline">task board</Link> to reassign open runs.</p>
        {!requests && !error && <p role="status">Loading leave requests…</p>}
        {requests?.length === 0 && <p className="text-sm">No leave requests.</p>}
        <ul className="divide-y divide-slate-100">
          {requests?.map((item) => (
            <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" key={item.id}>
              <div>
                <p className="font-medium">{item.user.name}{item.userId === me.id && " (you)"}</p>
                <p>
                  <time dateTime={item.fromDate}>{item.fromDate}</time> to <time dateTime={item.toDate}>{item.toDate}</time>
                  {" · "}<span className="capitalize">{item.status.toLowerCase()}</span>
                </p>
              </div>
              {item.userId !== me.id && item.status === "PENDING" && (
                <div className="flex gap-2">
                  <button className="btn" disabled={busy} onClick={() => decide(item.id, true)} aria-label={`Approve leave for ${item.user.name}`}>Approve</button>
                  <button className="btn-light disabled:opacity-50" disabled={busy} onClick={() => decide(item.id, false)} aria-label={`Reject leave for ${item.user.name}`}>Reject</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
