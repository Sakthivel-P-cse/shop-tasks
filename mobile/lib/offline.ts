import type { Evidence } from "@shop/shared";
import { Directory, File, Paths } from "expo-file-system";
import { api } from "./auth";
import { createQueue, type QueuedSubmission } from "./queue";

const box = new Directory(Paths.document, "queued-photos");
const index = new File(Paths.document, "queue.json");

async function load(): Promise<QueuedSubmission[]> {
  if (!index.exists) return [];
  try {
    return JSON.parse(await index.text()) as QueuedSubmission[];
  } catch {
    return [];
  }
}

async function save(items: QueuedSubmission[]): Promise<void> {
  if (!index.exists) index.create();
  index.writeSync(JSON.stringify(items));
}

/** Uploads one photo for a run and returns the key the server will recognise. */
export async function uploadPhoto(runId: string, uri: string): Promise<string> {
  // Not fetch(uri): on Android it answers "File not found" for some paths, and that text gets uploaded.
  const bytes = await new File(uri).arrayBuffer();
  const { key, url } = await api.request<{ key: string; url: string }>("/files/upload-url", {
    method: "POST",
    body: JSON.stringify({ kind: "proof", runId, contentType: "image/jpeg", bytes: bytes.byteLength }),
  });
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: bytes });
  if (!res.ok) throw new Error("The photo did not upload");
  return key;
}

export const queue = createQueue({
  load,
  save,
  upload: uploadPhoto,
  async send(item) {
    const { nonce } = await api.request<{ nonce: string }>(`/runs/${item.runId}/nonce`, { method: "POST" });
    await api.request(`/runs/${item.runId}/submit`, {
      method: "POST",
      body: JSON.stringify({ submissionId: item.submissionId, evidence: item.evidence, nonce }),
    });
  },
});

/** Keeps a photo somewhere the phone will not clear before we get to upload it. */
export function keepPhoto(uri: string): string {
  if (!box.exists) box.create();
  const kept = new File(box, `${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  new File(uri).copySync(kept);
  return kept.uri;
}

export type { Evidence };
