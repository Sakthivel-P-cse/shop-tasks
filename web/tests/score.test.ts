import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { rankPeople, rankSites, streak } from "@/server/ranking/rankings";
import { periodFor, pointsFor } from "@/server/ranking/score";
import { makeOrg, makeUser, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

const due = new Date("2026-01-01T17:30:00Z");
const run = (status: "APPROVED" | "OVERDUE" | "FAILED" | "EXCUSED" | "SUBMITTED", submittedAt?: Date) => ({
  status,
  dueAt: due,
  submittedAt,
});

it("scores on time 10, late 5, missed 0, and leaves out runs not yet counted", () => {
  expect(pointsFor(run("APPROVED", new Date("2026-01-01T17:00:00Z")))).toBe(10);
  expect(pointsFor(run("APPROVED", new Date("2026-01-01T18:00:00Z")))).toBe(5);
  expect(pointsFor(run("OVERDUE"))).toBe(0);
  expect(pointsFor(run("FAILED"))).toBe(0);
  expect(pointsFor(run("EXCUSED"))).toBeNull();
  expect(pointsFor(run("SUBMITTED", due))).toBeNull();
});

it("uses Monday to Sunday weeks and calendar months in IST", () => {
  expect(periodFor("week", "2026-12-11")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  expect(periodFor("week", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  expect(periodFor("month", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  expect(periodFor("month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
});

describe("rankings", () => {
  let org: Awaited<ReturnType<typeof makeOrg>>;
  let taskTypeId: string;
  const period = { from: "2026-12-01", to: "2026-12-31" };
  /** Ten consecutive days in December, all inside the period. */
  const dates = (n: number) => Array.from({ length: n }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

  beforeEach(async () => {
    await resetDb();
    org = await makeOrg();
    taskTypeId = (await db.taskType.create({ data: { name: "Labels", steps: [] } })).id;
  });

  async function person(name: string, siteId: string, role: "STAFF" | "MANAGER" = "STAFF") {
    const { user } = await makeUser({ role, siteId });
    return db.user.update({ where: { id: user.id }, data: { name } });
  }

  /** One task run for a person. */
  async function addRun(
    userId: string,
    siteId: string,
    date: string,
    status: "APPROVED" | "OVERDUE" | "FAILED" | "EXCUSED" | "SUBMITTED",
    submittedAt?: Date,
    reviewedAt?: Date,
    typeId = taskTypeId,
  ) {
    const task = await db.task.create({
      data: {
        taskTypeId: typeId,
        title: "Task",
        siteId,
        createdById: org.admin.user.id,
        deadlineTime: "17:30",
        repeat: "DAILY",
        startDate: date,
      },
    });
    await db.taskRun.create({
      data: {
        taskId: task.id,
        date,
        siteId,
        assigneeId: userId,
        steps: [],
        dueAt: istDateTime(date, "17:30"),
        status,
        submittedAt,
        reviewedAt,
      },
    });
  }

  const onTime = (date: string) => addedAt(date, "17:00");
  const late = (date: string) => addedAt(date, "18:00");
  const addedAt = (date: string, hhmm: string) => istDateTime(date, hhmm);

  it("ranks only people with 10 counted runs, and exposes only name, site, rank and score", async () => {
    const ana = await person("Ana", org.siteA.id);
    for (const date of dates(9)) await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date));
    expect(await rankPeople(period)).toEqual([]);

    await addRun(ana.id, org.siteA.id, "2026-12-10", "APPROVED", onTime("2026-12-10"));
    const [first] = await rankPeople(period);
    expect(Object.keys(first).sort()).toEqual(["name", "rank", "score", "site"]);
    expect(first).toEqual({ rank: 1, name: "Ana", site: "Shop A", score: 100 });
  });

  it("one perfect task does not put someone first, and managers are not ranked", async () => {
    const ben = await person("Ben", org.siteA.id);
    for (const date of dates(10)) await addRun(ben.id, org.siteA.id, date, "APPROVED", late(date));
    const cara = await person("Cara", org.siteA.id);
    await addRun(cara.id, org.siteA.id, "2026-12-01", "APPROVED", onTime("2026-12-01"));
    for (const date of dates(10).slice(1)) await addRun(cara.id, org.siteA.id, date, "OVERDUE");
    const mona = await person("Mona", org.siteA.id, "MANAGER");
    for (const date of dates(10)) await addRun(mona.id, org.siteA.id, date, "APPROVED", onTime(date));

    expect(await rankPeople(period)).toMatchObject([
      { rank: 1, name: "Ben", score: 50 },
      { rank: 2, name: "Cara", score: 10 },
    ]);
  });

  it("does not let a week of approved leave lower the score", async () => {
    const ana = await person("Ana", org.siteA.id);
    for (const date of dates(10)) await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date));
    for (const date of ["2026-12-11", "2026-12-12", "2026-12-13"]) await addRun(ana.id, org.siteA.id, date, "OVERDUE");
    await db.leave.create({ data: { userId: ana.id, fromDate: "2026-12-11", toDate: "2026-12-13", status: "APPROVED" } });

    expect(await rankPeople(period)).toMatchObject([{ name: "Ana", score: 100 }]);
  });

  it("judges on time by submission time, not by when the reviewer approved", async () => {
    const ana = await person("Ana", org.siteA.id);
    for (const date of dates(10)) {
      await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date), istDateTime(date, "23:00"));
    }
    expect(await rankPeople(period)).toMatchObject([{ score: 100 }]);
  });

  it("filters by task type", async () => {
    const ana = await person("Ana", org.siteA.id);
    const other = await db.taskType.create({ data: { name: "Other", steps: [] } });
    for (const date of dates(10)) await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date));
    expect(await rankPeople(period, other.id)).toEqual([]);
    expect(await rankPeople(period, taskTypeId)).toMatchObject([{ name: "Ana" }]);
  });

  it("breaks ties by more counted runs, then by name", async () => {
    const zed = await person("Zed", org.siteA.id);
    const amy = await person("Amy", org.siteA.id);
    const bob = await person("Bob", org.siteB.id);
    for (const date of dates(10)) {
      await addRun(zed.id, org.siteA.id, date, "APPROVED", onTime(date));
      await addRun(bob.id, org.siteB.id, date, "APPROVED", onTime(date));
    }
    for (const date of dates(11)) await addRun(amy.id, org.siteA.id, date, "APPROVED", onTime(date));

    expect((await rankPeople(period)).map((p) => p.name)).toEqual(["Amy", "Bob", "Zed"]);
  });

  it("averages people into a site score", async () => {
    const ana = await person("Ana", org.siteA.id);
    const ben = await person("Ben", org.siteA.id);
    const cara = await person("Cara", org.siteB.id);
    for (const date of dates(10)) {
      await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date));
      await addRun(ben.id, org.siteA.id, date, "APPROVED", late(date));
      await addRun(cara.id, org.siteB.id, date, "APPROVED", onTime(date));
    }
    expect(await rankSites(period)).toEqual([
      { rank: 1, name: "Shop B", score: 100 },
      { rank: 2, name: "Shop A", score: 75 },
    ]);
  });

  it("counts consecutive days with every run on time; days without runs do not break a streak", async () => {
    const ana = await person("Ana", org.siteA.id);
    for (const date of ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"]) {
      await addRun(ana.id, org.siteA.id, date, "APPROVED", onTime(date));
    }
    expect(await streak(ana.id, "2026-12-11")).toBe(4);
  });

  it("a late run or a missed run breaks the streak", async () => {
    const ana = await person("Ana", org.siteA.id);
    await addRun(ana.id, org.siteA.id, "2026-12-07", "APPROVED", onTime("2026-12-07"));
    await addRun(ana.id, org.siteA.id, "2026-12-08", "APPROVED", late("2026-12-08"));
    await addRun(ana.id, org.siteA.id, "2026-12-09", "APPROVED", onTime("2026-12-09"));
    expect(await streak(ana.id, "2026-12-09")).toBe(1);

    await addRun(ana.id, org.siteA.id, "2026-12-10", "OVERDUE");
    expect(await streak(ana.id, "2026-12-10")).toBe(0);
  });
});
