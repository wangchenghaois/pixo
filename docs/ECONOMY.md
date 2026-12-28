# PIXO Economy & Rules

PIXO uses **no speculative token**. USDG (Paxos Global Dollar, 6 decimals) is the only money in the system and is used for utility payments and sponsor-funded prizes. Paint credits are non-transferable internal accounting units.

## 1. Units & parameters

| Parameter | Value | Where |
|---|---|---|
| USDG decimals | 6 | `MockUSDG` / real USDG |
| Paint credits per USDG | 1,000 | `PaintShop.CREDITS_PER_USDG` |
| Minimum paint purchase | 0.1 USDG (100,000 base units) | `PaintShop.MIN_PURCHASE` |
| Daily free paint | 100 credits per wallet / 24h | `PaintShop.DAILY_FAUCET`, `FAUCET_COOLDOWN` |
| Cost per blank cell | 1 paint | `WallEngine::COST_EMPTY` |
| Cost per own cell | 1 paint | `WallEngine::COST_OWN` |
| Cost per rival cell | 2 paint | `WallEngine::COST_ENEMY` |
| Max stencil size | 8 × 8 cells | `TemplateRegistry.MAX_DIM` / `WallEngine::MAX_TEMPLATE_DIM` |
| Max stencil royalty | 10 USDG per use | `TemplateRegistry.MAX_ROYALTY` |
| Crew name | 2–32 bytes | `CrewRegistry` |
| Crew id | 1..4095 (12 bits) | `CrewRegistry.MAX_CREW_ID` |
| Wall | 32 × 32 = 1,024 cells | `WallEngine` |
| Districts | 8 | `WallEngine::WALL_COUNT` |
| Season duration | 1 hour – 30 days (default 7 days) | `SeasonManager.MIN_DURATION/MAX_DURATION`, `Deploy.s.sol` |

All parameters are constants for the hackathon MVP. Changing economics later means deploying a new `WallEngine`/`PaintShop` version and pointing `PixoGame` at it; no proxy upgrade risk.

## 2. Paint credits

- **Earn**: `claimDailyPaint()` grants 100 credits per wallet, immediately available on first call and once per 24 h after.
- **Buy**: `buyPaint(usdgAmount)` transfers USDG directly from the buyer to the treasury and credits `floor(usdgAmount × 1000 / 1e6)` paint. Non-standard/fee-on-transfer tokens are rejected by a balance-delta check.
- **Spend**: only authorised spenders (`PixoGame`) can deduct credits via `spendPaint`. Credits are non-transferable and have no monetary redemption value.
- **Grant**: owner or authorised spenders can grant promotional/reward paint (`grantPaint`).

### What 100 free credits buy

| Stencil | Non-empty cells | Free strokes/day (empty wall, 100 credits) |
|---|---|---|
| Estrela (3×3) | 5 | 20 |
| Xadrez (4×2) | 8 | 12 |
| Pixo Tag (6×3) | 9 | 11 |
| Cruz (5×5) | 9 | 11 |
| Raio (3×5) | 9 | 11 |
| Olho (5×3) | 9 | 11 |
| Onda (6×3) | 10 | 10 |
| Coração (5×4) | 11 | 9 |
| Sol (5×5) | 11 | 9 |
| Moldura (4×4) | 16 | 6 |

Covering rivals costs twice as much per cell, so coordinated crews should first spread on blank cells, then contest key positions. Numbers are tuned in the frontend demo; the contracts implement the same formulas.

## 3. Stencil royalties

- Every template is an ERC-721 in `TemplateRegistry` with `royaltyPerUse` (6-decimal USDG amount, 0 = free).
- Official templates: `mintBuiltin(creator, width, height, data, royalty)` by owner; approved immediately. Creators receive royalties (the deploy script passes `ARTIST_ADDRESS`, defaulting to deployer).
- Community templates: `createTemplate(...)` by anyone; starts unapproved; owner approves after review. Creator can call `setRoyalty` up to `MAX_ROYALTY`.
- On each use `useTemplate(payer, tokenId)`:
  1. increments `uses`;
  2. if royalty > 0, pulls USDG from `payer` into `TemplateRegistry` and adds to `claimableRoyalties[creator]`.
- Creators withdraw with `claimRoyalty()` (pull pattern). Accounting invariant: `USDG.balanceOf(TemplateRegistry) ≥ totalClaimable`.

Deployed official templates (10): Moldura (4×4, free), Estrela (3×3, free), Coração (5×4, free), Raio (3×5, free), Xadrez (4×2, free), Cruz (5×5, 0.25 USDG), Onda (6×3, 0.25 USDG), Pixo Tag (6×3, 0.25 USDG), Sol (5×5, 0.25 USDG), Olho (5×3, 0.25 USDG).

## 4. Seasons, scores and prize pools

- **Contribution score**: when a spray succeeds, `PixoGame` calls `SeasonManager.recordContribution(crewId, member, cells)` where `cells = empty + own + enemy` (all non-empty stencil cells). Scores are tracked per season, crew and member.
- **Sponsor pools**: anyone calls `sponsorPool(wallId, amount)` during an active season; USDG is escrowed in `SeasonManager` and tracked per `(season, wall)`.
- **Settlement**: after `endAt`, `settleSeason(seasonId)` is permissionless. For each wall:
  - `championCrew = WallEngine.topCrew(wallId)` (highest current cell count; tie → smaller crew id; blank → 0).
  - If `championCrew != 0` and pool > 0, the pool is reserved as `championPool[season][wall]` and `totalReserved += pool`.
  - Pools on blank walls stay unallocated; owner can `sweepUnallocated(seasonId, wallId, to)`.
- **Prize claim**: any member with score > 0 in the champion crew can call `claimPrize(seasonId, wallId)` once:
  `amount = floor(championPool × contributionScore[member] / totalScore[crew])`.
  Marked claimed before transfer, then USDG paid. Rounding dust stays in the contract (`totalReserved`).
- **Next season**: `PixoGame.startSeason(duration)` requires the previous season to be settled, then starts a new season and resets all walls in the same transaction.

### Worked example

Crew A leads Vila Madalena with 12 cells at season end; pool = 15 USDG.
- Alice contributed 4 cells, Dave contributed 8 cells this season → crew total = 12.
- Alice claims `15 × 4 / 12 = 5 USDG`; Dave claims `15 × 8 / 12 = 10 USDG`.
- If a third member contributed 1 cell (total 13): shares are ≈4.62, ≈9.23 and ≈1.15 USDG; about 0.01 USDG rounding dust remains in `SeasonManager`.

## 5. Revenue model (post-hackathon)

| Stream | Description |
|---|---|
| Paint packs | USDG proceeds go to treasury (currently 100% of packs; a future split can route a share to a community/ops treasury) |
| Stencil marketplace fee | Future: a small protocol fee on paid template uses, on top of the creator royalty |
| District sponsorships | Brands fund USDG prize pools for a district/season and get on-chain + event presence |
| White-label event walls | Festivals/meetups pay in USDG for a branded wall + prize pool |
| Champion prints / artist collabs | P2 collectibles with artist revenue share |

## 6. Anti-abuse & fairness

- Free daily paint means no purchase is required to compete; buying packs only adds volume.
- No betting, no chance-based payouts, no purchase-required lottery: prizes depend on on-chain cell control and contribution, which require skill/coordination.
- Crews and templates are public on-chain data; content moderation controls approval and crew deactivation (`setCrewActive`, `setApproved`).
- Crew ids capped at 4095 by the 12-bit packing; higher ids revert in `CrewRegistry`.
- Staking/bonding for community templates, anti-spam cooldowns and per-block rate limits are deliberate post-hackathon upgrades; MVP relies on paid paint + whitelisted official stencils.

## 7. Frontend demo parity

The local demo (`web/src/lib/game.ts`, `seed.ts`, `GameProvider.tsx`) uses the same constants and formulas. Demo differences (clearly labelled in the UI):
- Balances, rivals and events are simulated in `localStorage`; a "Add 25 test USDG" faucet exists for testing.
- Rival crews are bots; no real users are implied.
- Settlement is previewed as "projected prize"; a "Jump to season end" control lets reviewers test the reset flow instantly.
