import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { importSites, importTasks, importUsers } from "@/server/import/service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const admin = () => actor(org.admin.user);
const head = "name,phone,role,site,jobTitle";

it("imports valid users with temp passwords", async () => {
  const r = await importUsers(admin(), `${head}\nRavi,9876543210,STAFF,Shop A,Loader`);
  expect(r.created).toBe(1);
  expect(r.credentials[0].phone).toBe("+919876543210");
  expect(r.credentials[0].tempPassword).toHaveLength(12);
});

it("one bad row imports nothing and lists every bad row", async () => {
  await makeUser({ phone: "+919123456780" });
  const csv = [
    head,
    "Ok,9876543210,STAFF,Shop A,",
    "Bad,123,STAFF,Shop A,",
    "DupInFile,+91 98765 43210,STAFF,Shop A,",
    "DupInDb,9123456780,STAFF,Shop A,",
    "NoSite,9000000001,STAFF,Nowhere,",
  ].join("\n");
  const before = await db.user.count();
  await expect(importUsers(admin(), csv)).rejects.toMatchObject({
    code: "VALIDATION",
    details: [3, 4, 5, 6].map((row) => expect.objectContaining({ row })),
  });
  expect(await db.user.count()).toBe(before);
});

it("handles an Excel file with a BOM and blank last line", async () => {
  const csv = "﻿name,kind,lat,lng,radiusM\r\nG1,GODOWN,13.08,80.27,\r\n\r\n";
  expect(await importSites(admin(), csv)).toEqual({ created: 1 });
  expect((await db.site.findUniqueOrThrow({ where: { name: "G1" } })).radiusM).toBe(100);
});

it("an empty latitude is an error, not zero", async () => {
  await expect(importSites(admin(), "name,kind,lat,lng,radiusM\nG2,GODOWN,,80.27,")).rejects.toMatchObject({
    code: "VALIDATION",
    details: [expect.objectContaining({ row: 2 })],
  });
});

it("rejects a file with no rows or wrong columns", async () => {
  await expect(importSites(admin(), "")).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(importUsers(admin(), "a,b\n1,2")).rejects.toMatchObject({ code: "VALIDATION" });
});

it("only admin can import", async () => {
  await expect(importSites(actor(org.managerA.user), "")).rejects.toMatchObject({ code: "FORBIDDEN" });
});

const tasksHeader = "title,details,taskType,site,assigneePhone,deadline,repeat";
const importTime = new Date("2026-01-01T19:00:00Z");

it("imports assigned and open tasks starting the next Indian day", async () => {
  await createTaskType(admin(), { name: "Labels", steps: [{ name: "Print", proofs: ["CHECK"] }] });
  const csv = `${tasksHeader}\nLabels,Print barcodes,Labels,Shop A,${org.staffA.user.phone},23:00,DAILY\nBoxes,,Labels,Shop A,,23:00,ONCE`;

  expect(await importTasks(admin(), csv, importTime)).toEqual({ created: 2 });
  expect(await db.task.findMany({ orderBy: { title: "asc" } })).toMatchObject([
    { title: "Boxes", startDate: "2026-01-03", assigneeId: null },
    { title: "Labels", startDate: "2026-01-03", assigneeId: org.staffA.user.id },
  ]);
});

it("reports each bad task row and creates nothing", async () => {
  await createTaskType(admin(), { name: "Labels", steps: [{ name: "Print", proofs: ["CHECK"] }] });
  const csv = [
    tasksHeader,
    "Valid,,Labels,Shop A,,23:00,DAILY",
    `Wrong site,,Labels,Shop A,${org.staffB.user.phone},23:00,DAILY`,
    "Unknown type,,Missing,Shop A,,23:00,ONCE",
    "Bad deadline,,Labels,Shop A,,25:00,ONCE",
  ].join("\n");

  await expect(importTasks(admin(), csv, importTime)).rejects.toMatchObject({
    code: "VALIDATION", details: [3, 4, 5].map((row) => expect.objectContaining({ row })),
  });
  expect(await db.task.count()).toBe(0);
});
