import { randomUUID } from "node:crypto";
import { z } from "zod";

export { storage } from "./s3";

export interface Storage {
  uploadUrl(key: string, contentType: string, bytes: number): Promise<string>;
  downloadUrl(key: string): Promise<string>;
  delete(key: string): Promise<void>;
}

type FileKind = "reference" | "voice" | "proof";
const fileId = z.uuidv4();

export function newFileKey(kind: FileKind, ownerId: string): string {
  return `${kind}/${ownerId}/${randomUUID()}`;
}

export function isOwnedFileKey(key: string, kind: FileKind, ownerId: string): boolean {
  const prefix = `${kind}/${ownerId}/`;
  return key.startsWith(prefix) && fileId.safeParse(key.slice(prefix.length)).success;
}
