"use client";

import { istDate, type PublicRun } from "@shop/shared";
import { useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText } from "@/lib/forms";

interface LatestPosition {
  lat: number;
  lng: number;
  accuracyM: number;
  at: string;
}

const REFRESH_MS = 30_000;
const clock = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
const isDelivery = (run: PublicRun) => run.steps.some((step) => step.proofs.includes("OTP"));

/** Today's deliveries with the last point each person in progress sent. Refreshes every 30 seconds. */
export default function DeliveriesPage() {
  const [runs, setRuns] = useState<PublicRun[]>([]);
  const [positions, setPositions] = useState<Record<string, LatestPosition | null>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const board = await api.request<PublicRun[]>(`/runs?view=board&date=${istDate(new Date())}`);
        const deliveries = board.filter(isDelivery);
        const latest: Record<string, LatestPosition | null> = {};
        for (const run of deliveries) {
          if (run.status !== "IN_PROGRESS") continue;
          latest[run.id] = (await api.request<{ position: LatestPosition | null }>(`/runs/${run.id}/position`)).position;
        }
        if (!active) return;
        setRuns(deliveries);
        setPositions(latest);
        setError("");
      } catch (e) {
        if (active) setError(messageOf(e));
      }
    }
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <>
      <h1 className="text-xl font-semibold">Deliveries today</h1>
      <ErrorText message={error} />
      {runs.length === 0 && !error && <p className="card">No deliveries today.</p>}
      <ul className="space-y-3">
        {runs.map((run) => {
          const point = positions[run.id];
          return (
            <li key={run.id} className="card space-y-1 text-sm">
              <p className="font-medium">{run.task.title} · {run.status.replaceAll("_", " ").toLowerCase()}</p>
              <p>{run.assignee?.name ?? "Unassigned"} · {run.task.address ?? "No address"}</p>
              {run.task.customerPhone && <p>Customer: {run.task.customerPhone}</p>}
              {run.flagReason && <p className="text-red-800">Flagged: {run.flagReason}</p>}
              {run.status === "IN_PROGRESS" && (
                point ? (
                  <p>
                    Last position {clock.format(new Date(point.at))} (accuracy {Math.round(point.accuracyM)} m) ·{" "}
                    <a className="underline" href={`https://www.google.com/maps?q=${point.lat},${point.lng}`} target="_blank" rel="noreferrer">
                      Open in maps
                    </a>
                  </p>
                ) : (
                  <p>No position yet.</p>
                )
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
