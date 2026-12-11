"use client";

import type { ChallengeStanding, PublicChallenge } from "@shop/shared";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

interface ChallengeWithStandings {
  challenge: PublicChallenge;
  standings: ChallengeStanding[];
}

export default function ChallengesPage() {
  const me = useMe();
  const [items, setItems] = useState<ChallengeWithStandings[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const challenges = await api.request<PublicChallenge[]>("/challenges");
      const standings = await Promise.all(challenges.map((c) => api.request<ChallengeStanding[]>(`/challenges/${c.id}`)));
      setItems(challenges.map((challenge, i) => ({ challenge, standings: standings[i] })));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => void load(), [load]);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const v = formValues(e);
    setError("");
    setBusy(true);
    try {
      await post("/challenges", { name: v.name, startDate: v.startDate, endDate: v.endDate, targetPercent: Number(v.targetPercent) });
      form.reset();
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Site challenges</h1>
      <ErrorText message={error} />
      {me.role === "ADMIN" && (
        <form className="card space-y-3" onSubmit={(e) => void create(e)}>
          <h2 className="font-semibold">Set a challenge</h2>
          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
            <Field label="Name">
              <input className="input" name="name" maxLength={120} required />
            </Field>
            <Field label="Target: % done on time">
              <input className="input" name="targetPercent" type="number" min={1} max={100} defaultValue={90} required />
            </Field>
            <Field label="First day">
              <input className="input" name="startDate" type="date" required />
            </Field>
            <Field label="Last day">
              <input className="input" name="endDate" type="date" required />
            </Field>
            <div className="sm:col-span-2"><button className="btn">Create challenge</button></div>
          </fieldset>
        </form>
      )}
      {items?.length === 0 && <p className="card text-sm">No challenges yet.</p>}
      {items?.map(({ challenge, standings }) => (
        <section key={challenge.id} className="card space-y-2">
          <h2 className="font-semibold">{challenge.name}</h2>
          <p className="text-sm text-slate-600">{challenge.startDate} to {challenge.endDate} · target {challenge.targetPercent}% on time</p>
          {standings.length === 0 ? (
            <p className="text-sm">No counted tasks yet.</p>
          ) : (
            <ol className="space-y-1 text-sm">
              {standings.map((s) => (
                <li key={s.site} className="flex gap-3">
                  <span className="w-6">{s.rank}.</span>
                  <span className="flex-1">{s.site}</span>
                  <span>{s.percent}%</span>
                  <span>{s.met ? "Target met" : "Below target"}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </>
  );
}
