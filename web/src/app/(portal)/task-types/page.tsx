"use client";

import { proofKindSchema, type PublicTaskType, type Step } from "@shop/shared";
import { useEffect, useRef, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";

function TypeForm({
  current,
  onSave,
  onCancel,
}: {
  current: PublicTaskType | null;
  onSave: (type: PublicTaskType) => void;
  onCancel: () => void;
}) {
  const [steps, setSteps] = useState<(Step & { id: number })[]>(() =>
    current?.steps.map((step, id) => ({ ...step, id })) ?? [{ id: 0, name: "", proofs: ["CHECK"] }],
  );
  const nextId = useRef(steps.length);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function updateStep(id: number, change: Partial<Step>) {
    setSteps((draft) => draft.map((step) => (step.id === id ? { ...step, ...change } : step)));
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    const values = formValues(e);
    if (steps.some((step) => !step.proofs.length)) {
      setError("Choose at least one proof for each step.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      onSave(
        await post<PublicTaskType>(
          current ? `/task-types/${current.id}` : "/task-types",
          {
            name: values.name,
            steps: steps.map(({ name, proofs, target, scan }) => ({ name, proofs, target, scan })),
            trackLocation: values.trackLocation === "on",
            active: values.active === "on",
          },
          current ? "PATCH" : "POST",
        ),
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-3">
      <h2 className="font-semibold">{current ? "Edit task type" : "New task type"}</h2>
      <ErrorText message={error} />
      <fieldset disabled={busy} className="space-y-3">
        <Field label="Name">
          <input name="name" className="input" defaultValue={current?.name} maxLength={80} required />
        </Field>
        {steps.map((step, index) => (
          <fieldset key={step.id} className="space-y-2 rounded-md border border-slate-200 px-3 pb-3">
            <legend className="px-1 text-sm font-medium">Step {index + 1}</legend>
            <Field label={`Step ${index + 1} name`}>
              <input
                className="input"
                value={step.name}
                onChange={(e) => updateStep(step.id, { name: e.target.value })}
                maxLength={80}
                required
              />
            </Field>
            <fieldset className="flex flex-wrap gap-3 text-sm">
              <legend className="mb-1">Required proofs</legend>
              {proofKindSchema.options.map((proof) => (
                <label key={proof} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={step.proofs.includes(proof)}
                    onChange={(e) =>
                      updateStep(step.id, {
                        proofs: e.target.checked ? [...step.proofs, proof] : step.proofs.filter((p) => p !== proof),
                      })
                    }
                  />
                  {proof}
                </label>
              ))}
            </fieldset>
            {step.proofs.includes("LOCATION") && (
              <Field label="Location is checked against">
                <select className="input" value={step.target ?? ""} onChange={(e) => updateStep(step.id, { target: (e.target.value || undefined) as "SITE" | "TASK" | undefined })}>
                  <option value="">The task&apos;s map point if it has one, else the shop</option>
                  <option value="SITE">The shop</option>
                  <option value="TASK">The task&apos;s map point (customer)</option>
                </select>
              </Field>
            )}
            {step.proofs.includes("QR") && (
              <Field label="Code scanned">
                <select className="input" value={step.scan ?? "SITE"} onChange={(e) => updateStep(step.id, { scan: e.target.value as "SITE" | "ANY" })}>
                  <option value="SITE">The shop&apos;s screen code</option>
                  <option value="ANY">Any barcode (the value is kept)</option>
                </select>
              </Field>
            )}
            {steps.length > 1 && (
              <button
                type="button"
                className="btn-light"
                onClick={() => setSteps((draft) => draft.filter((item) => item.id !== step.id))}
              >
                Remove step {index + 1}
              </button>
            )}
          </fieldset>
        ))}
        {steps.length < 10 && (
          <button
            type="button"
            className="btn-light"
            onClick={() => {
              const id = nextId.current++;
              setSteps((draft) => [...draft, { id, name: "", proofs: ["CHECK"] }]);
            }}
          >
            Add step
          </button>
        )}
        <p className="text-sm text-slate-600">Only tasks whose steps use Check proof can be submitted in this phase.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="trackLocation" defaultChecked={current?.trackLocation} /> Track location during the task
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={current?.active ?? true} /> Active
        </label>
        <div className="flex gap-2">
          <button className="btn">{busy ? "Saving…" : "Save task type"}</button>
          <button className="btn-light" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}

export default function TaskTypesPage() {
  const isAdmin = useMe().role === "ADMIN";
  const [types, setTypes] = useState<PublicTaskType[] | null>(null);
  const [editing, setEditing] = useState<PublicTaskType | "new" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void api.request<PublicTaskType[]>("/task-types").then(setTypes).catch((e: unknown) => setError(messageOf(e)));
  }, []);

  function saved(type: PublicTaskType) {
    setTypes((rows) => [...(rows ?? []).filter((row) => row.id !== type.id), type].sort((a, b) => a.name.localeCompare(b.name)));
    setEditing(null);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Task types</h1>
        {isAdmin && <button className="btn" disabled={!types} onClick={() => setEditing("new")}>Add task type</button>}
      </div>
      <ErrorText message={error} />
      {editing && (
        <TypeForm
          key={editing === "new" ? "new" : editing.id}
          current={editing === "new" ? null : editing}
          onSave={saved}
          onCancel={() => setEditing(null)}
        />
      )}
      {!types && !error && <p role="status">Loading task types…</p>}
      {types?.length === 0 && <p className="card">No task types yet.</p>}
      {types?.map((type) => (
        <article key={type.id} className="card space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-semibold">{type.name}</h2>
            {isAdmin && <button className="btn-light" onClick={() => setEditing(type)}>Edit {type.name}</button>}
          </div>
          <p className="text-sm text-slate-600">
            {type.active ? "Active" : "Inactive"}{type.trackLocation && " · Location tracking"}
          </p>
          <ol className="list-decimal pl-5 text-sm">
            {type.steps.map((step, i) => <li key={i}>{step.name} · {step.proofs.join(", ")}</li>)}
          </ol>
        </article>
      ))}
    </>
  );
}
