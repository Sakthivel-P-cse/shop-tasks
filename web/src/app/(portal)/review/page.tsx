"use client";

import type { PublicRun } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";

interface ApprovalResult {
  approved: string[];
  skipped: { id: string; reason: string }[];
}

interface Files {
  referencePhotoUrl: string | null;
  voiceNoteUrl: string | null;
}

const clock = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function Attachments({ runId }: { runId: string }) {
  const [files, setFiles] = useState<Files | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    setBusy(true);
    try {
      setFiles(await api.request<Files>(`/runs/${runId}/files`));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button className="btn-light disabled:opacity-50" onClick={load} disabled={busy}>
        {busy ? "Loading…" : files ? "Refresh attachment links" : "Show attachments"}
      </button>
      <ErrorText message={error} />
      {files?.referencePhotoUrl && (
        <a className="block text-action underline" href={files.referencePhotoUrl} target="_blank" rel="noreferrer">
          Open reference photo (new tab)
        </a>
      )}
      {files?.voiceNoteUrl && <audio controls className="max-w-full" src={files.voiceNoteUrl} aria-label="Task voice note" />}
    </div>
  );
}

interface Proofs {
  proofs: {
    id: string;
    step: number;
    kind: string;
    photoUrl: string | null;
    lat: number | null;
    lng: number | null;
    accuracyM: number | null;
    number: number | null;
    flagged: boolean;
  }[];
  attempts: { id: string; reason: string; at: string }[];
}

/** What the person sent: photos, where they were, numbers, and any refused tries. */
function ProofDetails({ runId }: { runId: string }) {
  const [data, setData] = useState<Proofs | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      setData(await api.request<Proofs>(`/runs/${runId}/proofs`));
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <div className="space-y-2">
      <button className="btn-light" onClick={load}>
        {data ? "Refresh proof" : "Show proof"}
      </button>
      <ErrorText message={error} />
      {data?.proofs.map((p) => (
        <div key={p.id} className="text-sm">
          <strong>Step {p.step + 1} · {p.kind.toLowerCase()}</strong>
          {p.flagged && <span className="ml-2 rounded bg-amber-100 px-1">phone could not be verified</span>}
          {p.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived private link, nothing to optimise
            <img src={p.photoUrl} alt={`Proof photo for step ${p.step + 1}`} className="mt-1 max-h-60 rounded border" />
          )}
          {p.lat !== null && p.lng !== null && (
            <a className="ml-2 text-action underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`}>
              Map ({Math.round(p.accuracyM ?? 0)} m accuracy)
            </a>
          )}
          {p.number !== null && <span className="ml-2">Number: {p.number}</span>}
        </div>
      ))}
      {data?.proofs.length === 0 && <p className="text-sm text-muted">No proof was needed for this task.</p>}
      {data && data.attempts.length > 0 && (
        <div className="text-sm text-red-800">
          Refused tries:
          <ul>
            {data.attempts.map((a) => (
              <li key={a.id}>{clock.format(new Date(a.at))}: {a.reason}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function ReviewPage() {
  const [runs, setRuns] = useState<PublicRun[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ message: string; skipped?: string[] } | null>(null);

  const load = useCallback(
    () => api.request<PublicRun[]>("/runs?view=review")
      .then((list) => {
        setRuns(list);
        setSelected((previous) => previous.filter((id) => list.some((run) => run.id === id)));
        setRejecting((id) => list.some((run) => run.id === id) ? id : null);
      })
      .catch((err: unknown) => setError(messageOf(err))),
    [],
  );

  useEffect(() => void load(), [load]);

  async function approve() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const { approved, skipped } = await post<ApprovalResult>("/runs/approve", { runIds: selected });
      setResult({
        message: `Approved ${approved.length}.`,
        skipped: skipped.map(({ id, reason }) => `${runs?.find((run) => run.id === id)?.task.title ?? id}: ${reason}`),
      });
      setSelected([]);
      setRuns((previous) => previous?.filter((run) => !approved.includes(run.id)) ?? null);
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function reject(e: React.FormEvent<HTMLFormElement>, run: PublicRun) {
    const { reason } = formValues(e);
    setError("");
    setResult(null);
    if (!reason.trim()) {
      setError("Enter a reason for rejection.");
      return;
    }
    setBusy(true);
    try {
      await post(`/runs/${run.id}/reject`, { reason });
      setResult({ message: `Returned ${run.task.title} with the rejection reason.` });
      setRejecting(null);
      setSelected((previous) => previous.filter((id) => id !== run.id));
      setRuns((previous) => previous?.filter((row) => row.id !== run.id) ?? null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="text-sm text-muted">A task marked failed scores 0 unless you excuse it. Excused tasks are left out of scores.</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Review submissions</h1>
        <div className="flex gap-2">
          <button className="btn-light disabled:opacity-50" disabled={busy} onClick={() => { setError(""); void load(); }}>
            Refresh
          </button>
          <button className="btn" disabled={busy || !selected.length} onClick={approve}>
            Approve selected ({selected.length})
          </button>
        </div>
      </div>
      <ErrorText message={error} />
      {result && (
        <div className="card text-sm" role="status">
          <p>{result.message}</p>
          {!!result.skipped?.length && (
            <ul className="mt-2 list-disc pl-5">
              {result.skipped.map((reason, index) => <li key={index}>{reason}</li>)}
            </ul>
          )}
        </div>
      )}
      {!runs && !error && <p role="status">Loading submissions…</p>}
      {runs?.length === 0 && <p className="card">No submissions to review.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {runs?.map((run) => (
          <article key={run.id} className="card space-y-2 text-sm">
            <h2 className="font-semibold">{run.task.title}</h2>
            {run.flagReason && <p className="rounded bg-amber-100 px-2 py-1 font-semibold text-amber-950">⚠ Check this: {run.flagReason}</p>}
            <p>{run.assignee?.name ?? "Unassigned"} · {run.site.name} · {run.date}</p>
            {run.submittedAt && (
              <p className="text-muted">Submitted <time dateTime={run.submittedAt}>
                {clock.format(new Date(run.submittedAt))} IST
              </time></p>
            )}
            {run.task.details && <p className="whitespace-pre-wrap">{run.task.details}</p>}
            <ul className="list-disc pl-5">
              {run.steps.map((step, index) => <li key={index}>{step.name} · {step.proofs.join(", ")}</li>)}
            </ul>
            {(run.task.hasReferencePhoto || run.task.hasVoiceNote) && <Attachments runId={run.id} />}
            <ProofDetails runId={run.id} />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={selected.includes(run.id)} disabled={busy} onChange={(e) => {
                const checked = e.target.checked;
                setSelected((previous) => checked ? [...previous, run.id] : previous.filter((id) => id !== run.id));
              }} />
              Select {run.task.title} for approval
            </label>
            {rejecting === run.id ? (
              <form className="space-y-2" onSubmit={(e) => reject(e, run)}>
                <Field label="Reason for rejection">
                  <textarea name="reason" className="input" rows={2} maxLength={500} required disabled={busy} />
                </Field>
                <div className="flex gap-2">
                  <button className="btn" disabled={busy}>Send rejection</button>
                  <button className="btn-light" type="button" disabled={busy} onClick={() => setRejecting(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <button className="btn-light disabled:opacity-50" disabled={busy} onClick={() => setRejecting(run.id)}>
                Reject {run.task.title}
              </button>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
