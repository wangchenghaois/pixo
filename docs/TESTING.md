# Testing & Verification

Everything below was executed on 2026-12-28 in this workspace (Windows host + WSL2 Ubuntu 24.04 for Rust/Foundry, Node 26 + pnpm 11 for frontend/indexer).

## 1. Summary

| Layer | Command | Result |
|---|---|---|
| Stylus engine (Rust) | `cargo test` in `stylus/` | **14 passed, 0 failed** |
| Stylus engine WASM build | `cargo build --release --target wasm32-unknown-unknown` | Builds `target/wasm32-unknown-unknown/release/pixo_wall_engine.wasm` |
| Stylus ABI export | `cargo run --features export-abi` | Emits Solidity interface matching `contracts/src/interfaces/IWallEngine.sol` |
| Solidity contracts | `forge test` in `contracts/` | **76 passed, 0 failed, 0 skipped** across 5 suites |
| Local end-to-end deploy | `bash scripts/test-deploy-local.sh` (anvil) | Deploys 7 contracts, wires them, seeds 10 templates, starts season 1 |
| Web app build | `pnpm build` in `web/` | TypeScript + production build pass; 6 app routes + icon |
| Web app runtime checks | headless Chrome via Playwright at 1440×900 and 390×844 | No console errors; no horizontal overflow (`scrollWidth == innerWidth` on every route at 390 px); spray interaction verified (paint deducted, event recorded, localStorage persisted) |
| Indexer | `pnpm typecheck && pnpm build` + local run | Builds; `/health`, `/state`, `/walls`, `/events` respond (empty-state mode) |

## 2. Stylus engine tests (`stylus/src/lib.rs`)

Native tests use `stylus_sdk::testing::TestVM` (no chain required). They cover:

- constructor + one-time owner-only `setGame` (`ZeroAddress`, `GameAlreadySet`, `NotOwner`).
- `quote` on blank cells; empty template bytes skipped.
- `paint` on blank cells, repaint of own cells, overpainting rivals (costs 1 / 1 / 2).
- cells spanning two packed words across the 16-cell word boundary; only touched words become non-zero.
- `controlShare` changes after overpainting; `topCrew` ignores overwritten ownership.
- `topCrew` tie-break → smaller crew id; blank wall → 0.
- validation errors: invalid wall id, crew id 0 / 4096, dims > 8, data length mismatch, out of bounds, invalid colour byte (>16).
- access control: non-game caller rejected for `paint` and `resetWall`.
- `resetWall` clears all words and is game-only.
- `renderSvg` outputs SVG, single colour run, blank-wall background only.

Run:

```bash
cd stylus
cargo test
cargo build --release --target wasm32-unknown-unknown
cargo run --features export-abi
```

### Dependency pin note

`stylus-sdk 0.10.10` / `stylus-proc 0.10.10` do not compile with the newest `syn-solidity 1.8.1` (which requires `syn 3`). `Cargo.toml` pins:

```toml
alloy-sol-types = "=1.7.3"
alloy-primitives = "=1.8.1"
```

with `Cargo.lock` holding `syn-solidity 1.7.3`. Do not `cargo update` those crates until a newer `stylus-sdk` fixes the upstream mismatch.

## 3. Solidity tests (`contracts/test/`)

| Suite | What it covers |
|---|---|
| `PaintShop.t.sol` | quote math, pack purchases (pull USDG to treasury, no funds held), minimum purchase, allowance failure, daily faucet first-claim/cooldown/boundaries, spend permissions & insufficient balance, grant rules, admin only-owner, zero-address constructor, fuzz buy→spend accounting |
| `CrewRegistry.t.sol` | create crew, id sequencing, name length limits, join/leave, inactive crew, captain cannot leave, swap-and-pop membership, owner-only moderation, missing crew errors |
| `TemplateRegistry.t.sol` | community mint (unapproved), builtin mint (approved), validation (dims, length, empty, colour >16, royalty cap), approval only owner, use only game, royalty pull + creator claim + double-claim revert, zero-royalty use without USDG, royalty update rules, setGame once, interface support, fuzz royalty cap |
| `SeasonManager.t.sol` | start season (duration bounds, only game, previous-unsettled guard), activeSeasonId transitions, sponsor pools & reverts, contribution recording rules, settle timing/settlement, pro-rata claims, double claim, non-contributor, blank-wall unallocated pool sweep, allocated pool cannot be swept, second season after settlement, fuzz prizes never exceed pool and dust ≤ 1 base unit |
| `PixoGame.t.sol` | full integration flow with `MockWallEngine` + `MockUSDG`: crews, faucet, USDG pack, stencil royalty, spray, scores, sponsor pool, settle, pro-rata claims, next season resets walls; quotes; not-in-crew / invalid wall / no active season / unapproved or missing template / insufficient paint / unapproved royalty; pause & owner-only controls; free zero-royalty path; constructor checks |

Run:

```bash
cd contracts
forge test            # 76 tests
forge test -vvv --match-test test_FullSeasonFlow
bash ../scripts/test-deploy-local.sh   # anvil deploy smoke test (from repo root)
```

`MockWallEngine` is test-only and intentionally simpler than the Stylus engine (cost = non-empty bytes, share = sprayed cells). The real cost/covering logic is covered by the Rust tests, and the two sides share the same interface (`IWallEngine`).

## 4. Web app verification

```bash
cd web
pnpm install
pnpm build
pnpm start -p 3030
```

Manual/automated checks performed with headless Chrome:

- `/` (1440×900, 390×844): hero, demo wall preview, step cards, rails, city board, CTA all render; no console errors.
- `/play`: selecting a district/template, moving the anchor, clicking **Spray** deducts paint (e.g. Moldura 4×4 from a seeded wall cost 26), records `+16 crew score`, adds a feed event, updates control shares and persists to `localStorage` across navigation.
- `/crews`, `/templates`, `/rewards`, `/screen`: render without errors; `/rewards` grid has no empty gaps on desktop; `/screen` hides site chrome via `:has(.screen-page)`.
- 390 px overflow audit: `document.documentElement.scrollWidth === 390` on every route after fixing grid `min-width` issues in `.rails-*` and `.play-main`.
- Demo actions verified: daily faucet, buy paint pack, add test USDG, sponsor pool, switch/create crew, rival simulation toggle, jump-to-season-end → start next season.
- Stale/corrupt `localStorage` regression audit: partial old state (missing fields), invalid JSON, invalid walls/crews/pools/events, old version and empty crews all load cleanly through `sanitizeState` with zero page errors.
- Full click-through E2E (Playwright, desktop Chrome): 23 interactions across `/`, `/play`, `/crews`, `/rewards`, `/templates`, `/screen` with 0 page errors / console errors.

Screenshots saved in [`../screenshots/`](../screenshots): `desktop-home.png`, `desktop-play.png`, `mobile-home.png`, `mobile-play.png`, `mobile-rewards.png`.

## 5. Indexer verification

```bash
cd indexer
pnpm install && pnpm typecheck && pnpm build
cp .env.example .env   # empty contract addresses → empty-state mode
pnpm start
curl http://localhost:8787/health
curl http://localhost:8787/state
curl http://localhost:8787/walls
curl http://localhost:8787/events?limit=10
```

Observed: `/health` returns `{"ok":true,"chainId":421614,"rpcOk":true,"lastBlock":"...","updatedAt":...}`; empty-state endpoints return `[]` / `{}` with HTTP 200 (404 JSON with route list for unknown paths). Live-contract log ingestion has not been exercised against a deployed PixoGame yet.

## 6. Not yet tested / open items

- No deployed Stylus engine on Arbitrum Sepolia yet; native TestVM + WASM build only.
- No live testnet fork/integration test with the real Stylus contract and real USDG token (Foundry fork tests are a recommended next step; mainnet USDG address is `0x004B506865409877C9fA29bfb1ebA929984B9bbC`).
- Frontend is not yet wired to on-chain read/write; current browser tests cover the local demo mode only.
- No Slither/Aderyn run yet (forge lint is available in Forge 1.11 and reports style warnings; run static analyzers before any real deployment).
- No load/stress test of `WallEngine.paint` gas on a live Arbitrum chain; an estimate should be captured after the first Sepolia deploy.
