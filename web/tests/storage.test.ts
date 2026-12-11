import { afterAll, expect, it } from "vitest";
import { POST } from "@/app/api/v1/files/upload-url/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { isOwnedFileKey, newFileKey, storage } from "@/server/storage/storage";
import { makeOrg, request, resetDb, tokenFor } from "./helpers";

afterAll(() => db.$disconnect());

it("accepts generated keys only for the exact file kind and owner", () => {
  const key = newFileKey("reference", "owner");
  expect(isOwnedFileKey(key, "reference", "owner")).toBe(true);
  expect(isOwnedFileKey(key, "voice", "owner")).toBe(false);
  expect(isOwnedFileKey(key, "reference", "other-owner")).toBe(false);
  expect(isOwnedFileKey(`${key}/extra`, "reference", "owner")).toBe(false);
  expect(isOwnedFileKey("reference/owner/fake", "reference", "owner")).toBe(false);
});

it("signs both upload headers on the public endpoint for five minutes", async () => {
  const key = newFileKey("voice", "owner");
  const url = new URL(await storage.uploadUrl(key, "audio/webm", 3));
  expect(url.origin).toBe(new URL(env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT).origin);
  expect(url.pathname).toBe(`/${env.S3_BUCKET}/${key}`);
  expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toEqual(
    expect.arrayContaining(["content-length", "content-type", "host"]),
  );
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(new URL(await storage.downloadUrl(key)).searchParams.get("X-Amz-Expires")).toBe("300");
});

it("uploads and downloads privately and rejects modified upload headers", async () => {
  const key = newFileKey("reference", "owner");
  const bytes = new Uint8Array([0xff, 0xd8, 0xff]);
  const upload = await storage.uploadUrl(key, "image/jpeg", bytes.length);
  const download = await storage.downloadUrl(key);
  const put = (contentType: string, body: Uint8Array<ArrayBuffer>) =>
    fetch(upload, { method: "PUT", headers: { "Content-Type": contentType }, body });

  try {
    expect((await put("image/jpeg", bytes)).ok).toBe(true);
    expect((await put("image/png", bytes)).status).toBe(403);
    expect((await put("image/jpeg", new Uint8Array(bytes.length + 1))).status).toBe(403);
    const response = await fetch(download);
    expect(response.ok).toBe(true);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);

    const unsigned = new URL(download);
    unsigned.search = "";
    expect((await fetch(unsigned)).status).toBe(403);
  } finally {
    await storage.delete(key);
  }
});

it("issues uploads to permitted roles and validates the file type and size per kind", async () => {
  await resetDb();
  const { managerA, staffA } = await makeOrg();
  const manager = await tokenFor(managerA.user, managerA.password);
  const staff = await tokenFor(staffA.user, staffA.password);
  const post = (token: string, body: unknown) => POST(request("POST", "/api/v1/files/upload-url", { token, body }));
  const reference = { kind: "reference", contentType: "image/jpeg", bytes: 5 * 1024 * 1024 };
  const voice = { kind: "voice", contentType: "audio/mp4", bytes: 3 * 1024 * 1024 };

  expect((await post(staff, reference)).status).toBe(403);
  for (const file of [reference, voice]) {
    expect((await post(manager, { ...file, bytes: file.bytes + 1 })).status).toBe(400);
    const response = await post(manager, file);
    expect(response.status).toBe(200);
    expect((await response.json()).key).toMatch(new RegExp(`^${file.kind}/${managerA.user.id}/`));
  }
  expect((await post(manager, { ...voice, contentType: reference.contentType })).status).toBe(400);
  expect((await post(manager, { ...reference, bytes: 0 })).status).toBe(400);
});
