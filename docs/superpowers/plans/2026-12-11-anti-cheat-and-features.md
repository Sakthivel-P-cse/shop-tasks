# Plan: anti-cheat flags and new features

One commit per step, test first. Flags never block a submission; they ask a manager to look.

| # | Step | Where |
|---|---|---|
| 1 | Flags on submit: impossible travel, rushed delivery, dark photo | `web/src/server/proof/suspicion.ts`, called from `submit.ts`, saved to `TaskRun.flagReason` |
| 2 | Show flags on web and phone review screens | review pages |
| 3 | Insights page: today per branch, tasks often late, approvals made too quickly | `server/ranking/insights.ts`, `/insights` |
| 4 | Copy a branch's repeating tasks to another branch | Sites page |
| 5 | Telegram alerts to one manager group (off unless a bot token is set) | tick job |
| 6 | API guide with copy-paste examples | `docs/api.md` |
| 7 | Streak and badges on the phone home screen | `mobile/app/index.tsx` |
| 8 | Voice reply for "can't do this" | tickets |
| 9 | Shift swap requests | new table, phone and web |
| 10 | Tamil interface | phone app |

Done: steps 1 to 7, plus per-person rate limiting and "Report a problem". Not built yet: 8, 9 and 10.

Needs something from the owner, so not built: Play Integrity (Google Cloud project), Google Sheets sync (Google credentials), Tally connector (which billing product).

## Thresholds (step 1)

- Impossible travel: over 1 km from the person's last location proof at more than 120 km/h.
- Rushed delivery: handed over under 60 s after pick-up.
- Dark or blank photo: mean brightness under 25 of 255, or almost no contrast.

Not built: near-duplicate photos (a daily photo of the same counter looks the same by design).

KISS: reuses the existing flag field, tick job and notification table; the only new dependency is `sharp`, already installed by Next.js.
