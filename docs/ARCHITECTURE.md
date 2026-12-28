# PIXO Architecture

## 1. System overview

```
┌──────────────────────────── Browser (Next.js 16) ───────────────────────────┐
│  Landing / Play / Crews / Stencils / Wallet / Big screen                    │
│  • canvas wall renderer (same 16-colour palette + cell encoding)            │
│  • local demo store (localStorage) OR on-chain mode (next milestone)        │
└───────────────┬───────────────────────────────────────────────▲─────────────┘
                │ reads/writes (planned: viem + embedded wallet) │ /state, /walls, /events
                ▼                                               │
┌─────────────────────────────── Arbitrum One / Sepolia ────────┴─────────────┐
│                                                                             │
│  PixoGame (Solidity)  ──quote / paint / resetWall──►  WallEngine (Stylus)   │
│    │  checks crew, stencil, season                       Rust · packed walls│
│    │  spends paint, triggers royalty                     SVG renderer       │
│    │  records contribution                                                  │
│    ├──► PaintShop ────────── USDG (transferFrom)  → treasury                │
│    ├──► TemplateRegistry ─── USDG (transferFrom)  → pull-claim royalties    │
│    ├──► CrewRegistry                                                         │
│    └──► SeasonManager ────── USDG (sponsor / claimPrize)                    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
                ▲ logs / events
        viem indexer (indexer/)  → JSON API (/health, /state, /walls, /events)
```

## 2. Contracts

| Contract | Language | Responsibility |
|---|---|---|
| `WallEngine` (`stylus/src/lib.rs`) | Rust / Stylus SDK 0.10.10 | Authoritative wall state, `quote`, `paint`, `resetWall`, `controlShare`, `topCrew`, `wallWords`, `renderSvg`; one-time `setGame` by `owner`. **Intended production engine; cannot be activated while the protocol-wide Stylus activation pause is in effect.** |
| `WallEngineSolidity` (`contracts/src/WallEngineSolidity.sol`) | Solidity 0.8.28 | 1:1 EVM fallback of the same `IWallEngine` (same packing, cost rules, validation errors, tie-breaking, SVG). **Currently live on Arbitrum Sepolia** while Stylus activations are paused. 15 dedicated Foundry tests. |
| `PixoGame` (`contracts/src/PixoGame.sol`) | Solidity 0.8.28 | Orchestrates a spray: wall id → crew check → active season → approved stencil → quote → `PaintShop.spendPaint` → `TemplateRegistry.useTemplate` (USDG royalty) → `WallEngine.paint` → `SeasonManager.recordContribution` → `StrokePainted`. Owner can start a season (also resets all walls), pause/unpause |
| `PaintShop` | Solidity | Non-transferable paint credits, daily faucet (100 / 24h), USDG paint packs (1 USDG = 1,000 paint, min 0.1 USDG), spenders allowlist (`PixoGame`) |
| `CrewRegistry` | Solidity | Crew creation (2–32 char name, id 1..4095), join/leave, owner moderation (`setCrewActive`), membership views |
| `TemplateRegistry` | Solidity (ERC-721) | Stencil bytes + dimensions + per-use USDG royalty, creator-owned tokens, approval by owner, `useTemplate` (game only), pull-claim `claimRoyalty` |
| `SeasonManager` | Solidity | Season lifecycle (`startSeason` game only), USDG sponsor pools per district, contribution scores, `settleSeason` (snapshots `topCrew`), `claimPrize` pro-rata pull payments, `sweepUnallocated` for blank-wall pools |
| `MockUSDG`, `MockWallEngine` | Solidity | Test/testnet helpers only; never deployed on Arbitrum One by the deploy script |
| `WallEngine` test double | Stylus TestVM | Native Rust unit tests of the real engine (14 tests) |

Interfaces: [`contracts/src/interfaces/IWallEngine.sol`](../contracts/src/interfaces/IWallEngine.sol), [`IWallEngineAdmin.sol`](../contracts/src/interfaces/IWallEngineAdmin.sol).

## 3. WallEngine data model (Stylus)

- 8 walls (`WALL_COUNT = 8`), each 32×32 cells (`WALL_SIZE = 32`).
- One cell = 16 bits: low 12 bits `ownerCrewId` (0 = unclaimed, 1..4095), high 4 bits `colourIndex` (0..15).
  - Encoding: `cell = (crewId << 4) | colourIndex`.
  - Unclaimed cell = `0`.
- 16 cells per `uint256`; each wall row = 32 cells = 2 words; 32 rows = 64 words per wall; 8 walls = 512 words.
- Storage key: `(wallId << 6) | (row * 2 + half)`.
- Stencil bytes: `0` = leave cell untouched, `1..16` = colour index + 1. Max 8×8 cells, validated in both Rust and Solidity.
- Cost: `empty * 1 + own * 1 + enemy * 2` paint credits.
- `paint` only writes words whose packed cells actually changed; emitting `Painted(wallId, crewId, x, y, width, height, cost, empty, own, enemy)`.
- `topCrew` counts current cell owners; tie → smaller crew id; blank wall → `0`.
- `renderSvg` emits a compact 32×32 viewBox SVG with one `<rect>` per horizontal colour run, used for share images / champion art (P2).
- Access control: `owner` (set in constructor) may call `setGame` once; only `game` may call `paint` or `resetWall`. `game` starts at zero, so no writes are possible before wiring.
- Constructor is atomic through the Stylus deployer; tests use `stylus_sdk::testing::TestVM`.

## 4. Main flows

### Spray (`PixoGame.paint(wallId, templateId, x, y)`)

1. Validate wall id, crew membership (`CrewRegistry.crewOf(msg.sender) != 0`), active season (`SeasonManager.activeSeasonId() != 0`), template exists & approved.
2. `WallEngine.quote(...)` → `(cost, empty, own, enemy)`; reject zero-cost strokes.
3. `PaintShop.spendPaint(msg.sender, cost)` — reverts if paint is insufficient.
4. `TemplateRegistry.useTemplate(msg.sender, templateId)` — increments uses; pulls USDG royalty (if any) into the creator's claimable balance.
5. `WallEngine.paint(...)` — applies cells and emits `Painted`; `PixoGame` checks the actual cost matches the quote.
6. `SeasonManager.recordContribution(crewId, msg.sender, empty+own+enemy)`.
7. Emit `StrokePainted(...)` for the indexer/frontend.

The whole call is `nonReentrant` and `whenNotPaused`.

### Season lifecycle

1. Owner calls `PixoGame.startSeason(duration)` (1 hour ≤ duration ≤ 30 days).
2. `PixoGame` calls `SeasonManager.startSeason(duration)` (only game can) and resets walls 0..7 in the same transaction. Previous season must be settled.
3. During the season: sponsors call `SeasonManager.sponsorPool(wallId, amount)` with USDG; players spray.
4. After `endAt`, anyone calls `SeasonManager.settleSeason(seasonId)`: marks settled, snapshots `WallEngine.topCrew(wallId)` for all 8 walls, and reserves each funded pool as `championPool` for the winning crew. Blank walls keep their pools unallocated (owner may `sweepUnallocated`).
5. Members of a winning crew call `claimPrize(seasonId, wallId)`: `amount = championPool × contributionScore[member] / totalScore[crew]`, marked claimed before transfer, paid in USDG.
6. Owner/team can then start the next season (walls reset).

### USDG payments

- Paint packs: `usdg.safeTransferFrom(buyer, treasury, amount)`; `PaintShop` holds no user funds.
- Royalties: `usdg.safeTransferFrom(payer, TemplateRegistry, royalty)`; creators pull via `claimRoyalty()`.
- Pools: `usdg.safeTransferFrom(sponsor, SeasonManager, amount)`; winners pull via `claimPrize()`.
- All token interactions use OpenZeppelin `SafeERC20`; prize transfers follow checks-effects-interactions with `ReentrancyGuard`.

## 5. Web app (`web/`)

- Next.js 16 App Router, React 19, TypeScript, plain CSS design system (`src/app/globals.css`).
- Routes: `/` landing, `/play` local demo wall + spray ticket + standings + feed, **`/live` live on-chain page wired to Arbitrum Sepolia via viem**, `/crews`, `/templates`, `/rewards` (demo wallet, faucet, packs, sponsor pool, season preview), `/screen` big-screen mode.
- `src/lib/onchain.ts` holds the live Arbitrum Sepolia deployment addresses, ABIs (`parseAbi`), a public client + wall-word decoder, and wallet error helpers. `/live` reads walls, season, pools, templates, crews and `StrokePainted` events from chain, and sends transactions through an injected EVM wallet (`window.ethereum`): `createCrew`, `joinCrew`, `claimDailyPaint`, `MockUSDG.mint`, `approve`, `buyPaint`, `paint`, `sponsorPool`, `claimRoyalty`. It auto-switches/adds Arbitrum Sepolia. Read-only live mode works without any wallet; wallet signing needs a browser wallet (MetaMask/Rabby) to be verified manually.
- `/live` reads are verified headlessly against the real Sepolia deployment (live wall cells, 25 painted cells on Sé, 2 USDG pool, 10 templates, crews and stroke feed all render; no console errors; 390 px no overflow).
- `GameProvider` (`src/components/GameProvider.tsx`) holds the **local prototype state** in `localStorage` key `pixo-local-demo-v1`: 8 walls, crews, paint, USDG, season, pools, scores, template uses, events. State is loaded after mount and a splash is shown to avoid hydration mismatch. `src/lib/storage.ts` validates and sanitizes every stored field (walls, crews, pools, scores, events) and falls back to a fresh seeded board on corrupt/old data; `app/error.tsx` and `app/global-error.tsx` provide a "Reset demo data & reload" recovery screen if a client exception ever occurs.
- Game rules mirrored in `src/lib/game.ts` using the exact contract encoding (`cell = crewId * 16 + colourIndex`, template byte `0` skip / `1..16` colour+1, costs 1/1/2). `src/lib/seed.ts` seeds a deterministic Genesis board and simulates demo rivals every 6.5 s.
- Walls render on `<canvas>` at 32×32 with palette, mortar texture and a stencil ghost overlay; templates render as crisp SVGs (`TemplateGlyph`).
- **Current status:** the web UI has two modes: `/play` + demo wallet/crews/stencils/rewards run on the local prototype store, while `/live` is wired to the live Arbitrum Sepolia contracts (read + injected-wallet writes). Embedding a social-login wallet / paymaster and hosting the app publicly are the next steps.

## 6. Indexer (`indexer/`)

- TypeScript + viem. Polls events in ≤10,000-block chunks (`PixoGame`, `CrewRegistry`, `TemplateRegistry`, `SeasonManager`), reads walls via `WallEngine.wallWords` and season/pool/champion state via `SeasonManager`.
- In-memory snapshot + JSON endpoints; CORS enabled. See `indexer/README.md`.
- Prototype scope: no persistence or reorg handling yet (Ponder/Envio or Postgres + reorg logic recommended for production).

## 7. Design decisions and trade-offs

| Decision | Why |
|---|---|
| Cell-level ownership packed in 16 bits | Cheap SSTOREs on Arbitrum, every rule and leaderboard is derivable from chain state alone |
| Stylus for wall engine | Packing/unpacking, cost loops, control-share aggregation and SVG rendering are compute-heavy; Rust + Stylus gives cheap execution and a clear technical moat |
| Some logic in Solidity | ERC-721, SafeERC20 and pull-payment patterns are mature and easy to audit; Rust handles wall state, Solidity handles assets |
| Walls reset each season | Clean competition; prevents a stale crew owning walls forever without contributing; SVG/event history preserves art |
| Pull payments everywhere | One reverting or blacklisted recipient can never block a payout loop |
| No game token | Avoids securities/gambling concerns; USDG is used purely for utility payments and sponsor prizes |
| Frontend demo mode first | Lets the product and visual language be evaluated before funded deployments and wallet plumbing are complete |
