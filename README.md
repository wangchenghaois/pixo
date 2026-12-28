# PIXO — Paint the city. Own the block.

**On-chain street-art turf war for São Paulo.** Built for the **Arbitrum Open House São Paulo — Online Buildathon**.

Crews spray stencils onto district walls, cover rivals cell by cell and fight for neighborhood control. Paint packs, stencil royalties and sponsored district prize pools all settle in **Paxos USDG** on **Arbitrum One**. The packed wall engine is written in **Rust on Stylus**.

> `PIXO: a Sao Paulo street-art turf-war game on Arbitrum One. Crews spray templates on walls, cover rivals and fight for neighborhood control. Paint, template royalties and brand-sponsored prize pools use Paxos USDG. Stylus powers pixel logic and on-chain SVG art.`

---

## Repository map

| Path | What it is |
|---|---|
| [`stylus/`](stylus) | `WallEngine` — Stylus (Rust) contract: packed 32×32 walls, quoting, covering, control shares, on-chain SVG, wall reset |
| [`contracts/`](contracts) | Foundry project: `PixoGame`, `PaintShop`, `CrewRegistry`, `TemplateRegistry`, `SeasonManager`, mocks, deploy script, 76 tests |
| [`web/`](web) | Next.js 16 app: landing page, playable wall, crews, stencils, wallet/USDG flows, big-screen mode (local prototype demo) |
| [`indexer/`](indexer) | viem-based block indexer + JSON API (`/health`, `/state`, `/walls`, `/events`) |
| [`docs/`](docs) | Architecture, economy, threat model, testing, deployment guide, submission kit |
| [`scripts/`](scripts) | WSL tooling setup, local anvil deploy verification |
| [`screenshots/`](screenshots) | Verified desktop and mobile screenshots |

The product plan (Chinese) lives one level up: [`../PIXO-项目计划单.md`](../PIXO-项目计划单.md).

---

## The game

- **8 districts**: Sé, República, Liberdade, Bela Vista, Vila Madalena, Pinheiros, Santana, Ipiranga.
- **Walls**: 32×32 cells, 16-colour palette. A cell packs `ownerCrewId` (12 bits) + `colourIndex` (4 bits) into 16 bits; 16 cells are packed per `uint256` (64 words per wall).
- **Crews**: create a crew (12-bit id, max 4095) and become its captain. One wallet belongs to one crew at a time.
- **Stencils**: 10 official templates (1×1 to 6×3 cells… max 8×8). Bytes: `0` = untouched, `1..16` = colour index + 1. Stored on-chain with a per-use USDG royalty.
- **Spray cost**: blank cell `1` paint · own crew's cell `1` paint · rival's cell `2` paint.
- **Seasons**: a season starts by resetting every wall; the crew with the most cells on a district when the season ends becomes that district's champion and splits its sponsored USDG pool pro-rata by season contribution.
- **Paint credits**: non-transferable. `100` free per wallet every 24 hours; `1 USDG = 1,000` paint (min `0.1 USDG`). No speculative token, no wagering.

---

## Architecture

```
Next.js (wallet / canvas / crews / stats / big screen)      viem indexer → JSON API
                │                                                   ▲
                ▼                                                   │ events + reads
   PixoGame (Solidity) ──────────────► WallEngine (Stylus / Rust)
     │  validates crew, stencil, season      packed wall state, quote, paint,
     │  charges paint, calls engine           resetWall, controlShare, topCrew, renderSvg
     ├──► PaintShop            ◄── USDG ──  paint packs, daily faucet, credits
     ├──► TemplateRegistry     ◄── USDG ──  ERC-721 stencils, pull-claim royalties
     ├──► CrewRegistry                     crews & membership
     └──► SeasonManager        ◄── USDG ──  sponsor pools, scores, settle, pull-claim prizes
```

### USDG flows (Arbitrum One)

Paxos USDG on Arbitrum One: **`0x004B506865409877C9fA29bfb1ebA929984B9bbC`** (6 decimals, native issuance).

1. **Buy paint** — `PaintShop.buyPaint(amount)` pulls USDG straight to the treasury and credits non-transferable paint.
2. **Pay creators** — `TemplateRegistry.useTemplate(payer, tokenId)` collects the stencil royalty into a pull-claim balance; creators call `claimRoyalty()`.
3. **Win the district** — `SeasonManager.sponsorPool(wallId, amount)` escrows USDG during an active season. After `settleSeason`, the champion crew's members call `claimPrize(seasonId, wallId)` and receive `pool × memberScore / crewScore`.

Local devnets and Arbitrum Sepolia have no native USDG, so `MockUSDG` (same 6-decimal ERC-20 interface) is used there and clearly labelled; Arbitrum One scripts default to the real USDG address.

### Stylus WallEngine ABI

`owner()` · `game()` · `setGame(address)` (one-time, owner only) · `quote(...)` · `paint(...)` (game only) · `resetWall(uint256)` (game only) · `controlShare(uint256,uint32)` · `topCrew(uint256)` · `wallWords(uint256)` · `renderSvg(uint256)`

`paint` reverts with typed custom errors (`NotGame`, `InvalidWall`, `InvalidCrew`, `InvalidTemplate`, `OutOfBounds`, `InvalidColor`, `NotOwner`, `GameAlreadySet`, `ZeroAddress`) and emits `Painted`. The Solidity interface in [`contracts/src/interfaces/IWallEngine.sol`](contracts/src/interfaces/IWallEngine.sol) matches the ABI exported by `cargo run --features export-abi`.

---

## Verified status

| Area | Status |
|---|---|
| Stylus `WallEngine` | **14/14 Rust tests pass** (`cargo test`, native Stylus TestVM). Builds for `wasm32-unknown-unknown` release. ABI export verified. |
| Solidity | **76/76 Foundry tests pass** (unit + fuzz on PaintShop, CrewRegistry, TemplateRegistry, SeasonManager, PixoGame integration). |
| Deploy script | `Deploy.s.sol` runs end-to-end on a local anvil chain: deploys the stack, wires modules, seeds 10 official templates and starts season 1. |
| Frontend | Next.js 16 production build passes (6 routes). Checked at 1440×900 and 390×844: no horizontal overflow, no console errors. |
| Indexer | TypeScript build passes; serves `/health`, `/state`, `/walls`, `/events` (verified locally in empty-state mode). |
| **Local prototype demo** | The web app currently runs in **clearly-labelled local demo mode**: balances, rival moves and sprays are simulated in `localStorage` with the same rules and encodings as the contracts. **It is not yet wired to live chain transactions.** |
| **Public deployment** | **Not done yet**: Arbitrum Sepolia / Arbitrum One deployment needs a funded deploy key, then a public web URL, demo video and X post for submission. |

### Quick start

```bash
# 1) Stylus engine (Linux / WSL recommended)
cd stylus
cargo test
cargo build --release --target wasm32-unknown-unknown

# 2) Solidity contracts
cd ../contracts
forge test                     # 76 tests
# local anvil end-to-end deploy (from repo root):
bash scripts/test-deploy-local.sh

# 3) Web app (local prototype demo)
cd ../web
pnpm install
pnpm dev                       # or: pnpm build && pnpm start

# 4) Indexer
cd ../indexer
cp .env.example .env
pnpm install && pnpm build && pnpm start   # http://localhost:8787/health
```

On Windows, Foundry and Rust can run inside WSL (`scripts/wsl-setup.sh` + `scripts/install-foundry-wsl.sh`).

---

## Deploy status & next steps

The full deployment runbook is in [`docs/DEPLOYMENTS.md`](docs/DEPLOYMENTS.md). In short:

1. Deploy `WallEngine` via `cargo stylus deploy` with constructor arg `owner = deployer`.
2. Run `forge script script/Deploy.s.sol:Deploy --rpc-url <rpc> --broadcast` with `PRIVATE_KEY`, `WALL_ENGINE_ADDRESS`, and (for mainnet) the default real USDG address. The script calls `wallEngine.setGame(pixoGame)` on the engine.
3. Wire the deployed addresses into the web app / indexer (next engineering step).
4. Record the 3-minute demo, publish repo + site + X thread, submit on HackQuest before **2027-02-28 23:59 São Paulo time**.

Known limitations and trust assumptions are documented in [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md). This code is an unaudited hackathon prototype.

## License

[MIT](LICENSE)
