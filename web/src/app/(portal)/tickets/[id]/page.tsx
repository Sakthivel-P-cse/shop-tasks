"use client";

import type { PublicTicket, TicketStatus } from "@shop/shared";
import { use, useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../../me-context";

type Detail = PublicTicket & {
  photoUrl: string | null;
  comments: { id: string; body: string; at: string; author: { name: string } }[];
};

const NEXT: Record<TicketStatus, { status: TicketStatus; text: string }[]> = {
  OPEN: [{ status: "IN_PROGRESS", text: "Start working" }],
  ASSIGNED: [{ status: "IN_PROGRESS", text: "Start working" }],
  IN_PROGRESS: [{ status: "RESOLVED", text: "Mark resolved" }],
  RESOLVED: [{ status: "CLOSED", text: "Close" }, { status: "REOPENED", text: "Reopen" }],
  CLOSED: [],
  REOPENED: [{ status: "IN_PROGRESS", text: "Start working" }],
};

export default function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const [ticket, setTicket] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(
    () => api.request<Detail>(`/tickets/${id}`).then(setTicket).catch((e: unknown) => setError(messageOf(e))),
    [id],
  );
  useEffect(() => void load(), [load]);

  async function run(action: () => Promise<unknown>, done = "") {
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(done);
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  if (!ticket) return <ErrorText message={error} />;
  return (
    <>
      <h1 className="text-xl font-semibold">Ticket</h1>
      <ErrorText message={error} />
      {notice && <p role="status" className="card text-sm">{notice}</p>}
      <section className="card space-y-2 text-sm">
        <p className="font-medium">{ticket.description}</p>
        <p className="text-slate-600">
          {ticket.site.name} · raised by {ticket.raisedBy.name} · with {ticket.assignee?.name ?? "nobody"} ·{" "}
          {ticket.status.replaceAll("_", " ").toLowerCase()}
        </p>
        {ticket.item && <p>Damaged: {ticket.quantity} × {ticket.item}</p>}
        {ticket.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived private link
          <img src={ticket.photoUrl} alt="Photo attached to this ticket" className="max-h-72 rounded border" />
        )}
        <div className="flex flex-wrap gap-2">
          {NEXT[ticket.status].map((n) => (
            <button key={n.status} className="btn" onClick={() => run(() => post(`/tickets/${id}/status`, { status: n.status }))}>
              {n.text}
            </button>
          ))}
          {ticket.runId && me.role !== "STAFF" && ticket.category !== "TASK_DISPUTE" && (
            <button
              className="btn-light"
              onClick={() => run(() => post(`/runs/${ticket.runId}/excuse`, { reason: "Excused from ticket" }), "Task excused. It will not count against them.")}
            >
              Excuse the task
            </button>
          )}
        </div>
      </section>
      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">Comments</h2>
        {ticket.comments.map((c) => (
          <p key={c.id}><strong>{c.author.name}:</strong> {c.body}</p>
        ))}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            const form = e.currentTarget;
            const v = formValues(e);
            void run(async () => {
              await post(`/tickets/${id}/comments`, { body: v.body });
              form.reset();
            });
          }}
        >
          <Field label="Add a comment"><textarea name="body" className="input" required maxLength={2000} /></Field>
          <button className="btn-light">Send</button>
        </form>
      </section>
    </>
  );
}
