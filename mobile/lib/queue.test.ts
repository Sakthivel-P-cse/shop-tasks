import { ApiError, type Evidence, type Step } from "@shop/shared";
import { beforeEach, expect, it, vi } from "vitest";
import { canQueue, createQueue, type QueuedSubmission } from "./queue";

let saved: QueuedSubmission[];
const upload = vi.fn(async (_runId: string, uri: string) => `proof/u/${uri}`);
const send = vi.fn(async (_item: QueuedSubmission) => {});
const queue = () => createQueue({ load: async () => saved, save: async (items) => void (saved = items), upload, send });
const item = (id: string, evidence: Evidence[] = [], photos: Record<number, string> = {}): QueuedSubmission => ({
  submissionId: id,
  runId: `run-${id}`,
  evidence,
  photos,
});

beforeEach(() => {
  saved = [];
  upload.mockClear();
  send.mockReset();
  send.mockResolvedValue(undefined);
});

it("sends what was saved and empties the queue", async () => {
  const q = queue();
  await q.enqueue(item("a"));
  expect(await q.flush()).toEqual({ sent: 1, dropped: [] });
  expect(saved).toEqual([]);
});

it("keeps everything when the network is down", async () => {
  send.mockRejectedValue(new TypeError("Network request failed"));
  const q = queue();
  await q.enqueue(item("a"));
  await q.enqueue(item("b"));
  expect(await q.flush()).toEqual({ sent: 0, dropped: [] });
  expect(saved.map((i) => i.submissionId)).toEqual(["a", "b"]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("keeps items on a server error", async () => {
  send.mockRejectedValue(new ApiError("INTERNAL", "boom", 502));
  const q = queue();
  await q.enqueue(item("a"));
  await q.flush();
  expect(saved).toHaveLength(1);
});

it("drops an item the server refused for good, and says why", async () => {
  send.mockRejectedValueOnce(new ApiError("VALIDATION", "This photo was already used", 400));
  const q = queue();
  await q.enqueue(item("a"));
  await q.enqueue(item("b"));
  expect(await q.flush()).toEqual({ sent: 1, dropped: [{ runId: "run-a", message: "This photo was already used" }] });
  expect(saved).toEqual([]);
});

it("uploads a photo once even if sending has to be retried", async () => {
  send.mockRejectedValueOnce(new TypeError("offline"));
  const q = queue();
  await q.enqueue(item("a", [{ step: 0, kind: "PHOTO" }], { 0: "file:///photo.jpg" }));
  await q.flush();
  await q.flush();
  expect(upload).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ evidence: [{ step: 0, kind: "PHOTO", photoKey: "proof/u/file:///photo.jpg" }] }));
});

it("two flushes at once send each item once", async () => {
  const q = queue();
  await q.enqueue(item("a"));
  await Promise.all([q.flush(), q.flush()]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("a task that needs the shop's location or code cannot wait offline", () => {
  const steps = (...proofs: Step["proofs"]): Step[] => [{ name: "x", proofs }];
  expect(canQueue(steps("CHECK", "PHOTO", "NUMBER"))).toBe(true);
  expect(canQueue(steps("LOCATION"))).toBe(false);
  expect(canQueue(steps("PHOTO", "QR"))).toBe(false);
  expect(canQueue(steps("OTP"))).toBe(false);
});
