# Token Radar — token-radar-01

Which pre-token protocol is worth farming next, and what would its launch be worth?

## Model (lib/model.ts, derived only from the sealed snapshot)

`implied_value_usd = TVL × peer multiple × growth × maturity × reach`

- **Peer multiple**: median market-cap / TVL of the token-bearing protocols in
  the same DefiLlama category (global median when a category has no priced
  peer), clamped to 0.03–1.20.
- **Growth**: `1 + change_7d / 250`, clamped to 0.80–1.40.
- **Maturity**: 1.00 at listing, +0.10 over four years with no token; 0.95 when
  no listing date is reported.
- **Reach**: 1 + 0.04 per extra chain, capped at five extra chains.

Eligible rows record no token and are not a wrapped, staked, bridged or
versioned product of a token that already trades (the house watchlist rule,
re-derived from the snapshot's fields). The board ranks all 198 eligible
protocols — the 40 watchlist protocols plus 158 below the $50M floor.
Protocols whose token already trades (416) are set aside as live.

## Run

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `out/board.json`, `out/data.js`, copies `dashboard/` and
`screenshots/`, and writes `out/dossier.json` via `vendor/makefun-board.ts`.
Deterministic: the program rebuilds the board and refuses to write when the
two serialisations differ.

## Dashboard

`dashboard/index.html` + `app.css` + `app.js`, no network. Board, filter
(search / category / chain / sort / watchlist-only), and a detail drawer per
protocol with the model's own factors and five farm steps (each with a cost
and a time). Screenshot presets: `?shot=board`, `?shot=detail&slug=<slug>`,
`?shot=filtered`.

## Status

⚠️ `screenshots/` currently holds generated placeholder PNGs so the pipeline
runs end to end. Replace them with real browser renders of the dashboard
(board, detail view, filtered view) before submitting.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/musefireflyy/token-radar-01/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/musefireflyy/token-radar-01/reward.svg)](https://make.fun/c/token-radar-01)
