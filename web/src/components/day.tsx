import { statusLabels, summarizeDay, type PublicRun, type RunStatus } from "@shop/shared";
import { Ban, CheckCircle2, CircleDashed, Clock3, Eye, OctagonAlert, XCircle, type LucideIcon } from "lucide-react";
import { Water } from "@/components/water";

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Colour is never the only cue: every status also has its own icon and word. */
const looks: Record<RunStatus, { icon: LucideIcon; badge: string; plate: string; stop: string }> = {
  PENDING: { icon: CircleDashed, badge: "bg-amber-100 text-amber-900", plate: "bg-marigold text-ink", stop: "bg-marigold" },
  IN_PROGRESS: { icon: Clock3, badge: "bg-blue-100 text-blue-900", plate: "bg-blue-700 text-white", stop: "bg-blue-500" },
  SUBMITTED: { icon: Eye, badge: "bg-violet-100 text-violet-900", plate: "bg-violet-700 text-white", stop: "bg-violet-500" },
  APPROVED: { icon: CheckCircle2, badge: "bg-emerald-100 text-emerald-900", plate: "bg-emerald-700 text-white", stop: "bg-emerald-400" },
  OVERDUE: { icon: OctagonAlert, badge: "bg-red-100 text-red-900", plate: "bg-red-700 text-white", stop: "bg-red-500" },
  FAILED: { icon: XCircle, badge: "bg-red-100 text-red-900", plate: "bg-red-100 text-red-900", stop: "bg-red-300" },
  EXCUSED: { icon: Ban, badge: "bg-stone-200 text-stone-700", plate: "bg-stone-200 text-stone-700", stop: "bg-stone-400" },
};

export function StatusBadge({ status }: { status: RunStatus }) {
  const { icon: Icon, badge } = looks[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge}`}>
      <Icon aria-hidden className="size-3.5" />
      {statusLabels[status]}
    </span>
  );
}

/** The due time, set like a route number on a bus board. */
export function TimePlate({ run }: { run: PublicRun }) {
  const [time, meridiem] = clock.format(new Date(run.dueAt)).split(/\s/);
  return (
    <time dateTime={run.dueAt} className={`plate ${looks[run.status].plate}`}>
      <span className="text-xl font-extrabold">{time}</span>
      <span className="mt-1 text-[0.625rem] font-semibold uppercase">{meridiem} IST</span>
    </time>
  );
}

/** The whole day at a glance: counts first, then one stop per task in due order. */
export function DayBoard({ runs }: { runs: PublicRun[] }) {
  const day = summarizeDay(runs);
  const counts = [
    { label: "Late", value: day.late, tone: day.late > 0 ? "text-red-300" : "text-white" },
    { label: "To review", value: day.review, tone: "text-white" },
    { label: "Still to do", value: day.open, tone: "text-white" },
  ];
  return (
    <section aria-label="Day summary" className="glass-board rounded-[2rem] p-6 text-white sm:p-9">
      <Water level={day.total ? day.done / day.total : 0} />
      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <p className="text-lg text-sky-100">
          <strong className="mr-2 text-7xl font-extrabold text-white tabular-nums">
            {day.done}/{day.total}
          </strong>
          done
        </p>
        <dl className="flex gap-8">
          {counts.map((count) => (
            <div key={count.label}>
              <dd className={`text-3xl font-bold tabular-nums ${count.tone}`}>{count.value}</dd>
              <dt className="text-sm text-sky-100">{count.label}</dt>
            </div>
          ))}
        </dl>
      </div>
      <ol aria-label="Tasks in due order" className="relative mt-7 flex overflow-x-auto pb-1">
        {day.stops.map((run, index) => (
          <li
            key={run.id}
            title={`${clock.format(new Date(run.dueAt))} · ${run.task.title} · ${statusLabels[run.status]}`}
            className="relative flex h-6 min-w-6 flex-1 items-center justify-center before:absolute before:inset-x-0 before:h-1 before:bg-white/25"
          >
            <span
              className={`stop relative size-4 rounded-full ring-4 ring-white/30 ${looks[run.status].stop}`}
              style={{ animationDelay: `${Math.min(index, 20) * 35}ms` }}
            />
            <span className="sr-only">
              {run.task.title}: {statusLabels[run.status]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
