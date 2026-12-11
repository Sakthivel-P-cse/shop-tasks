"use client";

import { ApiError } from "@shop/shared";
import { useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText, Field } from "@/lib/forms";
import { useMe } from "../me-context";

interface Result {
  created: number;
  credentials?: { name: string; phone: string; tempPassword: string }[];
}
interface RowError {
  row: number;
  message: string;
}

function download(rows: NonNullable<Result["credentials"]>) {
  const quote = (v: string) => `"${v.replaceAll('"', '""')}"`;
  // A leading quote stops spreadsheets running a typed-in name as a formula.
  const safe = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);
  const csv = [
    "name,phone,password",
    ...rows.map((r) => [safe(r.name), r.phone, r.tempPassword].map(quote).join(",")),
  ].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "new-logins.csv" });
  a.click();
  URL.revokeObjectURL(url);
}

export default function ImportPage() {
  const me = useMe();
  const [result, setResult] = useState<Result | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get("file") as File;
    setError("");
    setRowErrors([]);
    setResult(null);
    try {
      setResult(
        await api.request<Result>(`/import/${data.get("kind")}`, {
          method: "POST",
          headers: { "content-type": "text/csv" },
          body: await file.text(),
        }),
      );
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) setRowErrors(err.details as RowError[]);
      setError(messageOf(err));
    }
  }

  if (me.role !== "ADMIN") return <p className="card">Only an admin can import.</p>;

  return (
    <>
      <h1 className="text-xl font-semibold">Import from CSV</h1>
      <form onSubmit={submit} className="card space-y-3">
        <Field label="What is in the file?">
          <select name="kind" className="input">
            <option value="sites">Sites: name, kind, lat, lng, radiusM</option>
            <option value="users">People: name, phone, role, site, jobTitle</option>
            <option value="tasks">Tasks: title, details, taskType, site, assigneePhone, deadline, repeat</option>
          </select>
        </Field>
        <Field label="CSV file">
          <input name="file" type="file" accept=".csv,text/csv" className="input" required />
        </Field>
        <button className="btn">Import</button>
      </form>
      <ErrorText message={error} />
      {rowErrors.length > 0 && (
        <ul className="card text-sm">
          {rowErrors.map((r) => (
            <li key={r.row}>
              Row {r.row}: {r.message}
            </li>
          ))}
        </ul>
      )}
      {result && (
        <div role="status" className="card space-y-2 text-sm">
          <p>Imported {result.created}.</p>
          {result.credentials && (
            <>
              <p>Download the temporary passwords now. They cannot be shown again.</p>
              <button className="btn" onClick={() => download(result.credentials!)}>
                Download logins
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
