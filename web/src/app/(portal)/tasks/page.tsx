"use client";

import { taskCreateSchema, type PublicTaskType, type PublicUser } from "@shop/shared";
import { useEffect, useRef, useState } from "react";
import { api, messageOf, post } from "@/lib/client";
import { ErrorText, Field, formValues } from "@/lib/forms";
import { useMe } from "../me-context";
import { recordVoice } from "./voice";

interface TaskOptions {
  types: PublicTaskType[];
  sites: { id: string; name: string; active: boolean }[];
  people: PublicUser[];
}

export default function TasksPage() {
  const me = useMe();
  const [options, setOptions] = useState<TaskOptions | null>(null);
  const [siteId, setSiteId] = useState(me.siteId ?? "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [voice, setVoice] = useState<{ blob: Blob; url: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [stopRecording, setStopRecording] = useState<(() => void) | null>(null);
  const capture = useRef<AbortController | null>(null);
  const uploads = useRef(new WeakMap<Blob, string>());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    void Promise.all([
      api.request<TaskOptions["types"]>("/task-types"),
      api.request<TaskOptions["sites"]>("/sites"),
      api.request<TaskOptions["people"]>("/users"),
    ])
      .then(([types, sites, people]) => setOptions({
        types: types.filter((type) => type.active),
        sites: sites.filter((site) => site.active),
        people,
      }))
      .catch((err: unknown) => setError(messageOf(err)));
  }, []);

  useEffect(() => () => capture.current?.abort(), []);
  useEffect(() => () => {
    if (voice) URL.revokeObjectURL(voice.url);
  }, [voice]);

  async function startRecording() {
    if (capture.current) return;
    const controller = new AbortController();
    capture.current = controller;
    setError("");
    setRecording(true);
    try {
      const blob = await recordVoice(controller.signal, (stop) => setStopRecording(() => stop));
      if (controller.signal.aborted) return;
      if (!blob.size) throw new Error("No audio was recorded. Try recording again.");
      if (blob.size > 3 * 1024 * 1024) throw new Error("The voice note exceeds 3 MB. Try a shorter recording.");
      setVoice({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      if (!controller.signal.aborted) setError(messageOf(err));
    } finally {
      capture.current = null;
      if (!controller.signal.aborted) {
        setStopRecording(null);
        setRecording(false);
      }
    }
  }

  async function upload(kind: "reference" | "voice", blob: Blob | undefined) {
    if (!blob) return;
    const uploaded = uploads.current.get(blob);
    if (uploaded) return uploaded;
    const { key, url } = await post<{ key: string; url: string }>("/files/upload-url", {
      kind,
      contentType: blob.type,
      bytes: blob.size,
    });
    const response = await fetch(url, {
      method: "PUT",
      headers: { "content-type": blob.type },
      body: blob,
    });
    if (!response.ok) throw new Error(kind === "reference" ? "Reference photo upload failed." : "Voice note upload failed.");
    uploads.current.set(blob, key);
    return key;
  }

  async function assign(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const values = formValues(e);
    const draft = taskCreateSchema.safeParse({
      taskTypeId: values.taskTypeId,
      title: values.title,
      details: values.details,
      siteId,
      assigneeId: values.assigneeId === "AUTO" ? undefined : values.assigneeId || undefined,
      assignMode: values.assigneeId === "AUTO" ? "AUTO" : undefined,
      deadlineTime: values.deadlineTime,
      repeat: values.repeat,
      startToday: values.startToday === "on",
      address: values.address || undefined,
      customerPhone: values.customerPhone || undefined,
      targetLat: values.targetLat ? Number(values.targetLat) : undefined,
      targetLng: values.targetLng ? Number(values.targetLng) : undefined,
      cashDue: values.cashDue ? Number(values.cashDue) : undefined,
    });
    setError("");
    setSaved("");
    if (!draft.success) {
      setError(draft.error.issues[0].message);
      return;
    }
    if (photo && (!["image/jpeg", "image/png"].includes(photo.type) || !photo.size || photo.size > 5 * 1024 * 1024)) {
      setError("Choose a JPEG or PNG reference photo up to 5 MB.");
      return;
    }
    setSaving(true);
    try {
      const referencePhotoKey = await upload("reference", photo ?? undefined);
      const voiceNoteKey = await upload("voice", voice?.blob);
      const task = await post<{ startDate: string }>("/tasks", { ...draft.data, referencePhotoKey, voiceNoteKey });
      form.reset();
      setPhoto(null);
      setVoice(null);
      setSaved(`Task assigned. Starts ${task.startDate} (IST).`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  const assignees = options?.people.filter(
    (person) => person.active && person.siteId === siteId && (me.role === "ADMIN" || person.role === "STAFF"),
  );

  return (
    <>
      <h1 className="text-xl font-semibold">New task</h1>
      <ErrorText message={error} />
      {saved && <p role="status" className="card text-sm">{saved}</p>}
      {!options && !error && <p role="status">Loading task options…</p>}
      {options && !options.types.length && <p className="card">An active task type is required.</p>}
      {options && !options.sites.length && <p className="card">An active site is required.</p>}
      {options && options.types.length > 0 && options.sites.length > 0 && (
        <form className="card" onSubmit={assign}>
          <fieldset disabled={saving} className="space-y-3">
            <Field label="Task type">
              <select className="input" name="taskTypeId" required>
                <option value="">Choose a type</option>
                {options.types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
              </select>
            </Field>
            <Field label="Title">
              <input className="input" name="title" maxLength={120} required />
            </Field>
            <Field label="Details (optional)">
              <textarea className="input" name="details" maxLength={2000} rows={3} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Site">
                <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)} required>
                  <option value="">Choose a site</option>
                  {options.sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                </select>
              </Field>
              <Field label="Assignee">
                <select key={siteId} className="input" name="assigneeId" disabled={!siteId}>
                  <option value="">Open to the whole site</option>
                  <option value="AUTO">Automatic (fewest open tasks)</option>
                  {assignees?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </Field>
              <Field label="Deadline (IST)">
                <input className="input" type="time" name="deadlineTime" defaultValue="23:00" required />
              </Field>
              <Field label="Repeat">
                <select className="input" name="repeat">
                  <option value="ONCE">One time</option>
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly (same weekday)</option>
                  <option value="MONTHLY">Monthly (same day)</option>
                </select>
              </Field>
            </div>
            <p className="text-sm text-slate-600">For a delivery, fill these in. The customer gets a code by SMS (not yet live).</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Delivery address (optional)">
                <input className="input" name="address" maxLength={200} />
              </Field>
              <Field label="Customer phone (optional)">
                <input className="input" name="customerPhone" inputMode="tel" />
              </Field>
              <Field label="Customer map point, latitude (optional)">
                <input className="input" name="targetLat" inputMode="decimal" />
              </Field>
              <Field label="Customer map point, longitude (optional)">
                <input className="input" name="targetLng" inputMode="decimal" />
              </Field>
              <Field label="Cash due (optional)">
                <input className="input" name="cashDue" inputMode="decimal" />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="startToday" /> Start today instead of tomorrow
            </label>
            <Field label="Reference photo (optional, JPEG or PNG, up to 5 MB)">
              <input
                className="input"
                type="file"
                accept="image/jpeg,image/png"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              />
            </Field>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Voice note (optional, up to 2 minutes)</legend>
              {!recording && (
                <button className="btn-light" type="button" onClick={startRecording}>
                  {voice ? "Record again" : "Record voice note"}
                </button>
              )}
              {recording && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="status" className="text-sm">{stopRecording ? "Recording…" : "Waiting for microphone…"}</p>
                  {stopRecording && <button className="btn-light" type="button" onClick={stopRecording}>Stop recording</button>}
                </div>
              )}
              {voice && !recording && (
                <div className="flex flex-wrap items-center gap-2">
                  <audio controls src={voice.url} aria-label="Recorded voice note" className="max-w-full" />
                  <button className="btn-light" type="button" onClick={() => setVoice(null)}>Remove recording</button>
                </div>
              )}
            </fieldset>
            <button className="btn" disabled={recording}>{saving ? "Assigning…" : "Assign task"}</button>
          </fieldset>
        </form>
      )}
      <TaskList key={saved} />
    </>
  );
}

interface TaskRow {
  id: string;
  title: string;
  repeat: "ONCE" | "DAILY" | "WEEKLY" | "MONTHLY";
  deadlineTime: string;
  active: boolean;
}

/** Every task, so a daily one made by mistake can be stopped. */
const repeatLabel: Record<TaskRow["repeat"], string> = {
  ONCE: "once",
  DAILY: "every day",
  WEEKLY: "every week",
  MONTHLY: "every month",
};

function TaskList() {
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setTasks(await api.request<TaskRow[]>("/tasks"));
    } catch (e) {
      setError(messageOf(e));
    }
  }
  useEffect(() => {
    void Promise.resolve().then(load);
  }, []);

  async function toggle(task: TaskRow) {
    setError("");
    try {
      await post(`/tasks/${task.id}`, { active: !task.active }, "PATCH");
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <section className="card space-y-2">
      <h2 className="text-lg font-semibold">All tasks</h2>
      <ErrorText message={error} />
      {tasks?.length === 0 && <p className="text-sm text-slate-600">No tasks yet.</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {tasks?.map((t) => (
          <li key={t.id} className="flex items-center justify-between py-2">
            <span>
              {t.title} · {repeatLabel[t.repeat]} · due {t.deadlineTime}
              {!t.active && <em className="ml-2 text-slate-500">stopped</em>}
            </span>
            <button className="btn-light" onClick={() => toggle(t)}>
              {t.active ? "Stop" : "Start again"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
