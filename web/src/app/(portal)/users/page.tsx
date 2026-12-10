"use client";

import type { PublicUser } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

interface Site {
  id: string;
  name: string;
}

export default function UsersPage() {
  const isAdmin = useMe().role === "ADMIN";
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [editing, setEditing] = useState<PublicUser | "new" | null>(null);
  const [password, setPassword] = useState<{ name: string; value: string } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      Promise.all([api.request<PublicUser[]>("/users"), api.request<Site[]>("/sites")])
        .then(([u, s]) => {
          setUsers(u);
          setSites(s);
        })
        .catch((e: unknown) => setError(messageOf(e))),
    [],
  );
  useEffect(() => void load(), [load]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    const v = formValues(e);
    const body = {
      name: v.name,
      phone: v.phone,
      role: v.role,
      siteId: v.siteId || null,
      jobTitle: v.jobTitle || null,
    };
    setError("");
    try {
      if (editing === "new") {
        const r = await post<{ user: PublicUser; tempPassword: string }>("/users", body);
        setPassword({ name: r.user.name, value: r.tempPassword });
      } else if (editing) {
        await post(`/users/${editing.id}`, { ...body, active: v.active === "on" }, "PATCH");
      }
      setEditing(null);
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function reset(user: PublicUser) {
    if (!window.confirm(`Reset the password for ${user.name}? They will be logged out.`)) return;
    setError("");
    try {
      const r = await post<{ tempPassword: string }>(`/users/${user.id}/reset-password`);
      setPassword({ name: user.name, value: r.tempPassword });
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const current = editing === "new" ? null : editing;
  const siteName = (id: string | null) => sites.find((s) => s.id === id)?.name ?? "All sites";

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">People</h1>
        {isAdmin && (
          <button className="btn" onClick={() => setEditing("new")}>
            Add person
          </button>
        )}
      </div>
      <ErrorText message={error} />
      {password && (
        <div role="status" className="card border-amber-300 bg-amber-50 text-sm">
          Temporary password for <strong>{password.name}</strong>: <code>{password.value}</code>. It is shown only once.
          <button className="btn-light ml-3" onClick={() => setPassword(null)}>
            Done
          </button>
        </div>
      )}
      {editing && (
        <form key={current?.id ?? "new"} onSubmit={save} className="card grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input name="name" className="input" defaultValue={current?.name} required />
          </Field>
          <Field label="Phone number">
            <input name="phone" className="input" inputMode="tel" defaultValue={current?.phone} required />
          </Field>
          <Field label="Role">
            <select name="role" className="input" defaultValue={current?.role ?? "STAFF"}>
              <option value="STAFF">Staff</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
            </select>
          </Field>
          <Field label="Site (not needed for admins)">
            <select name="siteId" className="input" defaultValue={current?.siteId ?? ""}>
              <option value="">None</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Job title (optional)">
            <input name="jobTitle" className="input" defaultValue={current?.jobTitle ?? ""} />
          </Field>
          {current && (
            <label className="flex items-center gap-2 text-sm">
              <input name="active" type="checkbox" defaultChecked={current.active} /> Active
            </label>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn">Save</button>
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
              <th>Phone</th>
              <th>Role</th>
              <th>Site</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-100">
                <td className="py-2">
                  {u.name}
                  {u.jobTitle && <span className="text-slate-500"> · {u.jobTitle}</span>}
                </td>
                <td>
                  <a href={`tel:${u.phone}`}>{u.phone}</a>
                </td>
                <td>{u.role.toLowerCase()}</td>
                <td>{siteName(u.siteId)}</td>
                <td>{u.active ? "Active" : "Disabled"}</td>
                <td className="space-x-2 text-right">
                  {isAdmin && (
                    <>
                      <button className="btn-light" onClick={() => setEditing(u)}>
                        Edit
                      </button>
                      <button className="btn-light" onClick={() => reset(u)}>
                        Reset password
                      </button>
                    </>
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
