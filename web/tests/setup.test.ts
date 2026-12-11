import argon2 from "argon2";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("argon2 loads on this Node", async () => {
  const h = await argon2.hash("password1", { type: argon2.argon2id });
  expect(h.startsWith("$argon2id$")).toBe(true);
});

it("audit log cannot be changed or deleted", async () => {
  const row = await db.auditLog.create({ data: { action: "TEST" } });
  await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "X" } })).rejects.toThrow();
  await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
});
