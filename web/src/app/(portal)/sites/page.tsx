"use client";

import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

interface Site {
  id: string;
  name: string;
  kind: "SHOP" | "GODOWN";
  lat: number;
  lng: number;
  radiusM: number;
  active: boolean;
}

export default function SitesPage() {
  const isAdmin = useMe().role === "ADMIN";
  const [sites, setSites] = useState<Site[]>([]);
  const [editing, setEditing] = useState<Site | "new" | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [copying, setCopying] = useState(false);

  const load = useCallback(
    () => api.request<Site[]>("/sites").then(setSites).catch((e: unknown) => setError(messageOf(e))),
    [],
  );
  useEffect(() => void load(), [load]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    const v = formValues(e);
    const body = { name: v.name, kind: v.kind, lat: Number(v.lat), lng: Number(v.lng), radiusM: Number(v.radiusM) };
    setError("");
    try {
      if (editing === "new") await post("/sites", body);
      else if (editing) await post(`/sites/${editing.id}`, { ...body, active: v.active === "on" }, "PATCH");
      setEditing(null);
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function copyTasks(e: React.FormEvent<HTMLFormElement>) {
    const { from, to } = formValues(e);
    setError("");
    setCopied("");
    setCopying(true);
    try {
      const result = await post<{ copied: number }>(`/sites/${to}/copy-tasks`, { fromSiteId: from });
      setCopied(result.copied ? `Copied ${result.copied} tasks.` : "Nothing to copy: that site already has them.");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setCopying(false);
    }
  }

  function useMyLocation(form: HTMLFormElement) {
    navigator.geolocation.getCurrentPosition(
      (p) => {
        (form.elements.namedItem("lat") as HTMLInputElement).value = p.coords.latitude.toFixed(6);
        (form.elements.namedItem("lng") as HTMLInputElement).value = p.coords.longitude.toFixed(6);
      },
      () => setError("Could not read your location"),
      { enableHighAccuracy: true },
    );
  }

  const current = editing === "new" ? null : editing;

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Sites</h1>
        {isAdmin && (
          <button className="btn" onClick={() => setEditing("new")}>
            Add site
          </button>
        )}
      </div>
      <ErrorText message={error} />
      {isAdmin && sites.length > 1 && (
        <form onSubmit={copyTasks} className="card flex flex-wrap items-end gap-3">
          {(["from", "to"] as const).map((name) => (
            <Field key={name} label={name === "from" ? "Copy repeating tasks from" : "To"}>
              <select name={name} className="input" required defaultValue="">
                <option value="" disabled>Choose a site</option>
                {sites.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          ))}
          <button className="btn" disabled={copying}>Copy tasks</button>
          {copied && <p role="status" className="text-sm">{copied}</p>}
        </form>
      )}
      {editing && (
        <form key={current?.id ?? "new"} onSubmit={save} className="card grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input name="name" className="input" defaultValue={current?.name} required />
          </Field>
          <Field label="Type">
            <select name="kind" className="input" defaultValue={current?.kind ?? "SHOP"}>
              <option value="SHOP">Shop</option>
              <option value="GODOWN">Godown</option>
            </select>
          </Field>
          <Field label="Latitude">
            <input name="lat" type="number" step="any" className="input" defaultValue={current?.lat} required />
          </Field>
          <Field label="Longitude">
            <input name="lng" type="number" step="any" className="input" defaultValue={current?.lng} required />
          </Field>
          <Field label="Allowed distance (metres)">
            <input name="radiusM" type="number" min={20} max={1000} className="input" defaultValue={current?.radiusM ?? 100} required />
          </Field>
          {current && (
            <label className="flex items-center gap-2 text-sm">
              <input name="active" type="checkbox" defaultChecked={current.active} /> Active
            </label>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn">Save</button>
            <button type="button" className="btn-light" onClick={(e) => useMyLocation(e.currentTarget.form!)}>
              Use my location
            </button>
            <button type="button" className="btn-light" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="py-2">Name</th>
              <th>Type</th>
              <th>Distance</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id} className="border-t border-line">
                <td className="py-2">{s.name}</td>
                <td>{s.kind === "SHOP" ? "Shop" : "Godown"}</td>
                <td>{s.radiusM} m</td>
                <td>{s.active ? "Active" : "Closed"}</td>
                <td className="text-right">
                  <a className="btn-light mr-2 inline-block" href={`/sites/${s.id}/qr`} target="_blank" rel="noreferrer">
                    Shop code
                  </a>
                  {isAdmin && (
                    <button className="btn-light" onClick={() => setEditing(s)}>
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {sites.length === 0 && <p className="py-3 text-sm text-muted">No sites yet.</p>}
      </div>
    </>
  );
}
