"use client";

import { apiKeyScopes, type ApiKeyScope, type PublicApiKey } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field } from "@/lib/forms";
import { useMe } from "../me-context";

export default function ApiKeysPage() {
  const me = useMe();
  const [keys, setKeys] = useState<PublicApiKey[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setKeys(await api.request<PublicApiKey[]>("/api-keys"));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  useEffect(() => {
    if (me.role !== "ADMIN") return;
    api
      .request<PublicApiKey[]>("/api-keys")
      .then(setKeys)
      .catch((e: unknown) => setError(messageOf(e)));
  }, [me.role]);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError("");
    try {
      const res = await post<{ key: string }>("/api-keys", {
        name: data.get("name"),
        scopes: data.getAll("scope"),
      });
      setCreated(res.key);
      e.currentTarget.reset();
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function revoke(id: string) {
    setError("");
    try {
      await post(`/api-keys/${id}`, undefined, "DELETE");
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  if (me.role !== "ADMIN") return <p className="card">Only an admin can manage API keys.</p>;

  return (
    <>
      <h1 className="text-xl font-semibold">API keys</h1>
      <form onSubmit={create} className="card space-y-3">
        <Field label="Name (what uses the key)">
          <input name="name" className="input" required maxLength={80} />
        </Field>
        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">What it may do</legend>
          {apiKeyScopes.map((scope: ApiKeyScope) => (
            <label key={scope} className="mr-4 inline-flex items-center gap-1">
              <input type="checkbox" name="scope" value={scope} /> {scope}
            </label>
          ))}
        </fieldset>
        <button className="btn">Create key</button>
      </form>
      {created && (
        <div className="card space-y-2">
          <p className="font-medium">Copy this key now. It will not be shown again.</p>
          <code className="block break-all rounded bg-slate-100 p-2 text-sm">{created}</code>
        </div>
      )}
      <ErrorText message={error} />
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-2">Name</th>
              <th className="p-2">Key</th>
              <th className="p-2">Scopes</th>
              <th className="p-2">Last used</th>
              <th className="p-2">Status</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id} className="border-t border-slate-200">
                <td className="p-2">{k.name}</td>
                <td className="p-2 font-mono">shk_{k.prefix}_…</td>
                <td className="p-2">{k.scopes.join(", ")}</td>
                <td className="p-2">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</td>
                <td className="p-2">{k.revokedAt ? "Revoked" : "Active"}</td>
                <td className="p-2">
                  {!k.revokedAt && (
                    <button className="btn-light" onClick={() => revoke(k.id)}>
                      Revoke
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
