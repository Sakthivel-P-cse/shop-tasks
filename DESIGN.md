# Design: depot board

Taken from bus destination boards. Light theme, because staff work in bright shops.

## Tokens

Defined in `web/src/app/globals.css` (`@theme`) and `mobile/lib/ui.tsx` (`colors`). Change both together.

| Name | Value | Use |
|---|---|---|
| board | `#0b3b2e` | shell: sidebar, headers, day summary |
| marigold | `#ffc42e` | current page, brand plate, tasks not started |
| action | `#0d7451` | things you can press |
| ink / muted | `#10211b` / `#39524a` | text |
| ground / line | `#e3f4fc` / `#d5e0d8` | page and borders |

Type: Anek Latin (add Anek Tamil with the Tamil UI).

## Glass

Panels are translucent with a light top edge, over a fixed colour wash of water blues.
Web blurs what is behind (`.card`, `.glass-board`). The phone uses translucency only: live blur is slow on Android.

## Signature

- **Time plate:** each task shows its due time in a block coloured by status.
- **Route line:** a day is one line with a stop per task.

## Rules

- A status always has a word and an icon, not only a colour.
- Phone targets are at least 52 dp high.
- One primary button per group; the rest are secondary or quiet.
