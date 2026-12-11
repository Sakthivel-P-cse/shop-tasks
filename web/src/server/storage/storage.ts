import { randomUUID } from "node:crypto";
import { z } from "zod";

export { storage } from "./s3";

export interface Storage {
  uploadUrl(key: string, contentType: string, bytes: number): Promise<string>;
  downloadUrl(key: string): Promise<string>;
  /** Reads a stored file. Throws if it is missing or larger than `maxBytes`. */
  read(key: string, maxBytes: number): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

type FileKind = "reference" | "voice" | "proof" | "ticket";
const fileId = z.uuidv4();

export function newFileKey(kind: FileKind, ownerId: string): string {
  return `${kind}/${ownerId}/${randomUUID()}`;
}

export function isOwnedFileKey(key: string, kind: FileKind, ownerId: string): boolean {
  const prefix = `${kind}/${ownerId}/`;
  return key.startsWith(prefix) && fileId.safeParse(key.slice(prefix.length)).success;
}
