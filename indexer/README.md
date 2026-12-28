# PIXO Indexer

Lightweight viem-based indexer + JSON API for PIXO on Arbitrum.

## What it does

- Polls `StrokePainted`, crew, template and season events in chunked block ranges.
- Reads the 8 walls directly from the Stylus `WallEngine.wallWords(wallId)` and decodes each cell
  into the same encoding as the frontend (`crewId * 16 + colourIndex`, `0` = empty).
- Reads the active season, district pools and (after settlement) champion crews from `SeasonManager`.
- Serves JSON with permissive CORS so the web app or any dashboard can consume it.

## Run

```bash
cp .env.example .env
pnpm install
pnpm build
pnpm start          # serves on http://localhost:8787
```

Requires Node 20+ (tested with Node 26 and pnpm 11). With no contract addresses configured the
indexer starts in empty-state mode, which is handy for local UI development.

## Endpoints

| Endpoint | Description |
|---|---|
| `GET /health` | Liveness, chain id, last indexed block, RPC status |
| `GET /state` | Season, pools, champions, wall leaders, crews, templates, recent events |
| `GET /walls` | Full decoded walls (8 × 1024 cell codes), leaders and painted-cell counts |
| `GET /events?limit=50` | Latest indexed events (max 500, newest first) |

## Notes

- State is kept in memory; restarting the indexer replays events from `START_BLOCK` (or the latest
  `BACKFILL_BLOCKS`). For production use, persist events in Postgres and add reorg handling —
  Ponder or Envio are natural drop-in replacements for this prototype.
- All 256-bit values in events are serialized as decimal strings.
- USDG amounts include both `baseUnits` (6-decimal integer string) and human-readable `usdg`.
