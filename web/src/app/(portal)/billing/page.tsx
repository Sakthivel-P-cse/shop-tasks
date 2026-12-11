"use client";

import { ApiError, type PublicUser } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field } from "@/lib/forms";
import { useMe } from "../me-context";

interface BillRow {
  id: string;
  externalId: string;
  type: "SALE" | "CANCELLED" | "REFUND";
  amountPaise: number;
  discountPaise: number;
  billedAt: string;
  flags: string[];
  billingUserId: string;
  reviewedById: string | null;
  site: { name: string };
  user: { name: string } | null;
}
interface UploadResult {
  created: number;
  updated: number;
  unmapped: string[];
}
interface RowError {
  row: number;
  message: string;
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

export default function BillingPage() {
  const me = useMe();
  const [bills, setBills] = useState<BillRow[]>([]);
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [error, setError] = useState("");

  async function load() {
    try {
      setBills(await api.request<BillRow[]>("/billing/bills"));
      setPeople(await api.request<PublicUser[]>("/users"));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  useEffect(() => {
    if (me.role !== "ADMIN") return;
    Promise.all([api.request<BillRow[]>("/billing/bills"), api.request<PublicUser[]>("/users")])
      .then(([rows, list]) => {
        setBills(rows);
        setPeople(list);
      })
      .catch((e: unknown) => setError(messageOf(e)));
  }, [me.role]);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = new FormData(e.currentTarget).get("file") as File;
    setError("");
    setRowErrors([]);
    setResult(null);
    try {
      setResult(
        await api.request<UploadResult>("/billing/upload", {
          method: "POST",
          headers: { "content-type": "text/csv" },
          body: await file.text(),
        }),
      );
      await load();
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) setRowErrors(err.details as RowError[]);
      setError(messageOf(err));
    }
  }

  async function map(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError("");
    try {
      await post("/billing/users", { billingUserId: data.get("billingUserId"), userId: data.get("userId") });
      e.currentTarget.reset();
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function review(id: string) {
    setError("");
    try {
      await post(`/billing/bills/${id}/review`);
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  if (me.role !== "ADMIN") return <p className="card">Only an admin can see billing.</p>;

  return (
    <>
      <h1 className="text-xl font-semibold">Billing audit</h1>
      <form onSubmit={upload} className="card space-y-3">
        <Field label="Bills CSV">
          <input name="file" type="file" accept=".csv,text/csv" className="input" required />
        </Field>
        <button className="btn">Import bills</button>
        {result && (
          <p className="text-sm">
            {result.created} new, {result.updated} changed.
            {result.unmapped.length > 0 && ` Billing IDs not linked to anyone yet: ${result.unmapped.join(", ")}`}
          </p>
        )}
      </form>
      {rowErrors.length > 0 && (
        <ul className="card text-sm">
          {rowErrors.map((r) => (
            <li key={`${r.row}-${r.message}`}>
              Line {r.row}: {r.message}
            </li>
          ))}
        </ul>
      )}
      <ErrorText message={error} />
      <form onSubmit={map} className="card flex flex-wrap items-end gap-3">
        <Field label="Billing ID">
          <input name="billingUserId" className="input" required />
        </Field>
        <Field label="Person">
          <select name="userId" className="input" required defaultValue="">
            <option value="" disabled>
              Choose
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <button className="btn-light">Link billing ID</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-2">When</th>
              <th className="p-2">Site</th>
              <th className="p-2">Person</th>
              <th className="p-2">Type</th>
              <th className="p-2">Amount</th>
              <th className="p-2">Discount</th>
              <th className="p-2">Flags</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id} className="border-t border-slate-200">
                <td className="p-2">{new Date(b.billedAt).toLocaleString("en-IN")}</td>
                <td className="p-2">{b.site.name}</td>
                <td className="p-2">{b.user?.name ?? `Unlinked (${b.billingUserId})`}</td>
                <td className="p-2">{b.type}</td>
                <td className="p-2">{rupees(b.amountPaise)}</td>
                <td className="p-2">{rupees(b.discountPaise)}</td>
                <td className="p-2 font-medium text-amber-700">{b.flags.join(", ")}</td>
                <td className="p-2">
                  {b.reviewedById ? (
                    "Reviewed"
                  ) : (
                    <button className="btn-light" onClick={() => review(b.id)}>
                      Mark reviewed
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
