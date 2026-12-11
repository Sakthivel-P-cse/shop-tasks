import { ApiError, type Evidence, type Step } from "@shop/shared";

export interface QueuedSubmission {
  submissionId: string;
  runId: string;
  evidence: Evidence[];
  /** Photos still on this phone, by index into `evidence`. */
  photos: Record<number, string>;
}

export interface QueueDeps {
  load(): Promise<QueuedSubmission[]>;
  save(items: QueuedSubmission[]): Promise<void>;
  /** Uploads one photo and returns its storage key. */
  upload(runId: string, uri: string): Promise<string>;
  send(item: QueuedSubmission): Promise<void>;
}

/** Location and shop-code proof must be made on the spot, so those tasks are never saved for later. */
export const canQueue = (steps: Step[]): boolean =>
  steps.every((s) => s.proofs.every((p) => p === "CHECK" || p === "PHOTO" || p === "NUMBER"));

// 4xx means the server looked at it and said no; retrying will not help. 401 and 429 are about us, not the data.
const refusedForGood = (e: unknown): e is ApiError =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429;

export function createQueue(deps: QueueDeps) {
  let flushing: Promise<{ sent: number; dropped: { runId: string; message: string }[] }> | null = null;

  async function run() {
    let sent = 0;
    const dropped: { runId: string; message: string }[] = [];
    for (let item of await deps.load()) {
      try {
        for (const [index, uri] of Object.entries(item.photos)) {
          const photoKey = await deps.upload(item.runId, uri);
          const { [Number(index)]: _done, ...rest } = item.photos;
          item = {
            ...item,
            photos: rest,
            evidence: item.evidence.map((e, i) => (i === Number(index) ? { ...e, photoKey } : e)),
          };
          await replace(item); // remember the upload so a retry does not repeat it
        }
        await deps.send(item);
        await remove(item.submissionId);
        sent += 1;
      } catch (e) {
        if (refusedForGood(e)) {
          dropped.push({ runId: item.runId, message: e.message });
          await remove(item.submissionId);
          continue;
        }
        break; // offline or server trouble: keep this and everything after it
      }
    }
    return { sent, dropped };
  }

  async function replace(item: QueuedSubmission) {
    await deps.save((await deps.load()).map((i) => (i.submissionId === item.submissionId ? item : i)));
  }
  async function remove(id: string) {
    await deps.save((await deps.load()).filter((i) => i.submissionId !== id));
  }

  return {
    async enqueue(item: QueuedSubmission) {
      await deps.save([...(await deps.load()), item]);
    },
    flush() {
      flushing ??= run().finally(() => (flushing = null));
      return flushing;
    },
    async count() {
      return (await deps.load()).length;
    },
  };
}
