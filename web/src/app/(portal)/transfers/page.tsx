"use client";

import { transferCreateSchema, type TransferView } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

interface Destination {
  id: string;
  name: string;
}

/** Stock sent between sites. Items are typed one per line as: code, name, quantity sent. */
export default function TransfersPage() {
  const me = useMe();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [transfers, setTransfers] = useState<TransferView[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    void api.request<Destination[]>("/transfers/destinations").then(setDestinations).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  useEffect(() => {
    void api.request<TransferView[]>("/transfers").then(setTransfers).catch((e: unknown) => setError(messageOf(e)));
  }, [refresh]);

  async function cancel(t: TransferView) {
    if (!window.confirm(`Cancel the transfer from ${t.fromSite} to ${t.toSite}?`)) return;
    setError("");
    setSaved("");
    try {
      await post(`/transfers/${t.id}/cancel`);
      setSaved("Transfer cancelled.");
    } catch (err) {
      setError(messageOf(err));
    }
    setRefresh((n) => n + 1);
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = formValues(e);
    const items = (values.items ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [code = "", name = "", sent = ""] = line.split(",").map((part) => part.trim());
        return { code, name, sent: Number(sent) };
      });
    const draft = transferCreateSchema.safeParse({ toSiteId: values.toSiteId, items });
    setError("");
    setSaved("");
    if (!draft.success) {
      setError(draft.error.issues[0].message);
      return;
    }
    setSaving(true);
    try {
      await post("/transfers", draft.data);
      form.reset();
      setSaved("Transfer created. Submit its dispatch task on your task list to send the stock.");
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Stock transfers</h1>
      <ErrorText message={error} />
      {saved && <p role="status" className="card text-sm">{saved}</p>}
      {me.siteId && (
        <form className="card space-y-3" onSubmit={send}>
          <fieldset disabled={saving} className="space-y-3">
            <Field label="Send to">
              <select className="input" name="toSiteId" required>
                <option value="">Choose a site</option>
                {destinations.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
              </select>
            </Field>
            <Field label="Items, one per line: code, name, quantity sent">
              <textarea className="input font-mono" name="items" rows={5} required placeholder={"A1, Rice 5kg, 10\nB2, Sugar 1kg, 4"} />
            </Field>
            <button className="btn" type="submit">Create transfer</button>
          </fieldset>
        </form>
      )}
      <ul className="space-y-3">
        {transfers.map((t) => (
          <li key={t.id} className="card text-sm">
            <p className="font-medium">{t.fromSite} to {t.toSite} · {t.status.toLowerCase()}</p>
            <ul className="mt-1">
              {t.items.map((item) => (
                <li key={item.code}>
                  {item.name} ({item.code}): {item.sent !== undefined ? `sent ${item.sent}, ` : ""}
                  received {item.received ?? "not yet"}
                </li>
              ))}
            </ul>
            {t.canCancel && (
              <button type="button" className="btn-light mt-2" onClick={() => cancel(t)}>Cancel transfer</button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
