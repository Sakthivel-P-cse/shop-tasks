# Design: open water

Frosted glass over a slow ocean. Light theme, because staff work in bright shops.

## Tokens

Defined in `web/src/app/globals.css` (`@theme`) and `mobile/lib/ui.tsx` (`colors`). Change both together.

| Name | Value | Use |
|---|---|---|
| board | `#06294a` | deep water: phone header, day summary, login panel |
| action | `#0369a1` | things you can press (shown as a sky to blue gradient) |
| marigold | `#ffc42e` | tasks not started |
| ink / muted | `#062033` / `#31536b` | text |
| ground / line | `#dff3fd` / `#bfdcec` | page and borders |

Type: Anek Latin (add Anek Tamil with the Tamil UI).

## Glass

Panels are translucent with a light top edge, over a fixed colour wash of water blues.
Web blurs what is behind (`.card`, `.glass-board`). The phone uses translucency only: live blur is slow on Android.

## Signature

- **The day fills with water** up to the share of tasks done (`components/water.tsx`, `Water` in `ui.tsx`).
- **Time plate:** each task shows its due time in a block coloured by status.
- **Route line:** a day is one line with a stop per task.

Motion stops for people who turn it off.

## Rules

- A status always has a word and an icon, not only a colour.
- Phone targets are at least 52 dp high.
- One primary button per group; the rest are secondary or quiet.
