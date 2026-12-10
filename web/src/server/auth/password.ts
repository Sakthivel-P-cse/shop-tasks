import { randomBytes } from "node:crypto";
import argon2 from "argon2";

export const hashPassword = (plain: string): Promise<string> => argon2.hash(plain, { type: argon2.argon2id });

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export const generateTempPassword = (): string => randomBytes(9).toString("base64url");
