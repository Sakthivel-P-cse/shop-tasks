"use client";

import { triggerRuleSchema, type PublicTriggerRule } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";

interface Site {
  id: string;
  name: string;
}
interface TaskTypeOption {
  id: string;
  name: string;
  active: boolean;
}

const eventLabel: Record<string, string> = {
  TRANSFER_DISPATCHED: "Stock dispatched to this site",
  BILL_CREATED: "New bill for this site",
};

/** Admins only. A trigger rule makes an automatic task when its event happens at its site. */
export default function AutomationPage() {
  const [rules, setRules] = useState<PublicTriggerRule[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [types, setTypes] = useState<TaskTypeOption[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    void Promise.all([api.request<Site[]>("/sites"), api.request<TaskTypeOption[]>("/task-types")])
      .then(([s, t]) => {
        setSites(s);
        setTypes(t.filter((type) => type.active));
      })
      .catch((e: unknown) => setError(messageOf(e)));
  }, []);

  useEffect(() => {
    void api.request<PublicTriggerRule[]>("/trigger-rules").then(setRules).catch((e: unknown) => setError(messageOf(e)));
  }, [refresh]);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const values = formValues(e);
    const draft = triggerRuleSchema.safeParse({
      event: values.event,
      siteId: values.siteId,
      taskTypeId: values.taskTypeId,
      title: values.title,
      dueInMinutes: Number(values.dueInMinutes),
    });
    e.preventDefault();
    setError("");
    setSaved("");
    if (!draft.success) {
      setError(draft.error.issues[0].message);
      return;
    }
    try {
      await post("/trigger-rules", draft.data);
      form.reset();
      setSaved("Rule added.");
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function toggle(rule: PublicTriggerRule) {
    setError("");
    try {
      await post(`/trigger-rules/${rule.id}`, { active: !rule.active }, "PATCH");
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold">Automatic tasks</h1>
      <ErrorText message={error} />
      {saved && <p role="status" className="card text-sm">{saved}</p>}
      <form className="card grid gap-3 sm:grid-cols-2" onSubmit={create}>
        <Field label="When">
          <select className="input" name="event" required>
            {Object.entries(eventLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <Field label="Site">
          <select className="input" name="siteId" required>
            <option value="">Choose a site</option>
            {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
          </select>
        </Field>
        <Field label="Task type">
          <select className="input" name="taskTypeId" required>
            <option value="">Choose a type</option>
            {types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
        </Field>
        <Field label="Title">
          <input className="input" name="title" maxLength={120} required />
        </Field>
        <Field label="Due within (minutes)">
          <input className="input" name="dueInMinutes" type="number" min={1} defaultValue={120} required />
        </Field>
        <div className="flex items-end">
          <button className="btn" type="submit">Add rule</button>
        </div>
      </form>
      <ul className="space-y-2">
        {rules.map((rule) => (
          <li key={rule.id} className="card flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1">
              {rule.title} · {eventLabel[rule.event] ?? rule.event} · {rule.siteName} · {rule.taskTypeName} · due in {rule.dueInMinutes} min
            </span>
            <button className="btn-light" onClick={() => toggle(rule)}>{rule.active ? "Turn off" : "Turn on"}</button>
          </li>
        ))}
      </ul>
    </>
  );
}
