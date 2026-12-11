"use client";

import type { PublicRedemption, PublicReward, PublicUser } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

interface RewardsView {
  balance: number;
  rewards: PublicReward[];
}

export default function RewardsPage() {
  const me = useMe();
  const isAdmin = me.role === "ADMIN";
  const [rewards, setRewards] = useState<RewardsView | null>(null);
  const [redemptions, setRedemptions] = useState<PublicRedemption[]>([]);
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  const load = useCallback(async () => {
    try {
      const [r, q, p] = await Promise.all([
        api.request<RewardsView>("/rewards"),
        api.request<PublicRedemption[]>("/redemptions"),
        api.request<PublicUser[]>("/users"),
      ]);
      setRewards(r);
      setRedemptions(q);
      setPeople(p.filter((u) => u.role === "STAFF" && u.id !== me.id));
    } catch (e) {
      setError(messageOf(e));
    }
  }, [me.id]);

  useEffect(() => void load(), [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setError("");
    setResult("");
    setBusy(true);
    try {
      await action();
      setResult(done);
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function giveKudos(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const values = formValues(e);
    await run(async () => {
      await post("/kudos", { userId: values.userId, points: Number(values.points), message: values.message });
      form.reset();
    }, "Kudos sent.");
  }

  async function addReward(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const values = formValues(e);
    await run(async () => {
      await post("/rewards", { name: values.name, cost: Number(values.cost) });
      form.reset();
    }, "Reward added.");
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Rewards and kudos</h1>
      <ErrorText message={error} />
      {result && <p role="status" className="card text-sm">{result}</p>}

      <form className="card space-y-3" onSubmit={(e) => void giveKudos(e)}>
        <h2 className="font-semibold">Say thank you</h2>
        <fieldset className="grid gap-3 sm:grid-cols-3" disabled={busy}>
          <Field label="Person">
            <select className="input" name="userId" required defaultValue="">
              <option value="" disabled>Choose</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Points (1 to 10)">
            <input className="input" name="points" type="number" min={1} max={10} defaultValue={5} required />
          </Field>
          <Field label="Message">
            <input className="input" name="message" maxLength={200} required />
          </Field>
          <div className="sm:col-span-3"><button className="btn">Send kudos</button></div>
        </fieldset>
        <p className="text-xs text-slate-600">Up to 30 points a week. Kudos add to a person&apos;s reward points, not their ranking.</p>
      </form>

      {isAdmin && (
        <>
          <form className="card space-y-3" onSubmit={(e) => void addReward(e)}>
            <h2 className="font-semibold">Add a reward</h2>
            <fieldset className="grid gap-3 sm:grid-cols-3" disabled={busy}>
              <Field label="Name">
                <input className="input" name="name" maxLength={80} required />
              </Field>
              <Field label="Cost in points">
                <input className="input" name="cost" type="number" min={1} required />
              </Field>
              <div className="self-end"><button className="btn">Add reward</button></div>
            </fieldset>
          </form>

          <div className="card space-y-2">
            <h2 className="font-semibold">Rewards</h2>
            {rewards?.rewards.map((r) => (
              <div key={r.id} className="flex items-center gap-3 text-sm">
                <span className="flex-1">{r.name} · {r.cost} points</span>
                <span>{r.active ? "Active" : "Inactive"}</span>
                <button className="btn-light" disabled={busy} onClick={() => void run(() => api.request(`/rewards/${r.id}`, { method: "PATCH", body: JSON.stringify({ active: !r.active }) }), "Reward updated.")}>
                  {r.active ? "Make inactive" : "Make active"}
                </button>
              </div>
            ))}
          </div>

          <div className="card space-y-2">
            <h2 className="font-semibold">Requests to approve</h2>
            {redemptions.length === 0 && <p className="text-sm text-slate-600">No requests waiting.</p>}
            {redemptions.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="flex-1">{r.user.name} asked for {r.reward.name} ({r.cost} points)</span>
                <button className="btn" disabled={busy} onClick={() => void run(() => post(`/redemptions/${r.id}`, { approve: true }), "Request approved.")}>Approve</button>
                <button className="btn-light" disabled={busy} onClick={() => void run(() => post(`/redemptions/${r.id}`, { approve: false }), "Request rejected.")}>Reject</button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
