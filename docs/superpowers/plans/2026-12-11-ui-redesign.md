# UI redesign: "depot board"

Look taken from bus destination boards: deep green shell, marigold signage, Anek type (it has a Tamil sibling).
Signature: every task shows its due time as a coloured plate, and the day is a route line with one stop per task.
No feature, API or database changes.

1. `shared`: status labels and day summary (tested).
2. Web: tokens and classes in `globals.css`, sidebar shell, board summary, login.
3. Mobile: `lib/ui.tsx` theme and parts, home, tasks, task, check-in, login, team, rankings, progress.
4. Verify: tests, type check, build, screenshots.

KISS: restyle shared pieces first; only the busiest screens get new layout.
