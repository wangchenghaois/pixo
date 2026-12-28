# PIXO — Paint the city. Own the block.

**On-chain street-art turf war for São Paulo.** Built for the **Arbitrum Open House São Paulo — Online Buildathon**.

**Live app:** https://wangchenghaois.github.io/pixo/ (on-chain: https://wangchenghaois.github.io/pixo/live/) · **Repo:** https://github.com/wangchenghaois/pixo

Crews spray stencils onto district walls, cover rivals cell by cell and fight for neighborhood control. Paint packs, stencil royalties and sponsored district prize pools all settle in **Paxos USDG** on **Arbitrum One**. The packed wall engine is written in **Rust on Stylus**.

> `PIXO: a Sao Paulo street-art turf-war game on Arbitrum One. Crews spray templates on walls, cover rivals and fight for neighborhood control. Paint, template royalties and brand-sponsored prize pools use Paxos USDG. Stylus powers pixel logic and on-chain SVG art.`

---

## Repository map

| Path | What it is |
|---|---|
| [`stylus/`](stylus) | `WallEngine` — Stylus (Rust) contract: packed 32×32 walls, quoting, covering, control shares, on-chain SVG, wall reset (14 tests, WASM build; waiting for Stylus activation to resume) |
| [`contracts/`](contracts) | Foundry project: `PixoGame`, `PaintShop`, `CrewRegistry`, `TemplateRegistry`, `SeasonManager`, `WallEngineSolidity` (1:1 fallback engine), mocks, deploy script, 92 tests |
| [`web/`](web) | Next.js 16 app: landing, local playable demo (`/play`), **live on-chain page (`/live`)** wired to Arbitrum Sepolia via viem, crews, stencils, wallet, big-screen mode |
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
| Solidity | **92/92 Foundry tests pass** across 6 suites (PaintShop, CrewRegistry, TemplateRegistry, SeasonManager, PixoGame integration, WallEngineSolidity). |
| **Live on Arbitrum Sepolia** | **Deployed and smoke-tested end-to-end** — see addresses and tx hashes below. All 7 contracts are **Sourcify exact-match verified**. |
| Deploy script | `Deploy.s.sol` runs end-to-end on local anvil and on Arbitrum Sepolia (7 contracts, 10 templates, season 1). |
| Frontend | **Public at https://wangchenghaois.github.io/pixo/** (GitHub Pages static export). Next.js 16 production build passes (7 app routes + icon). Local demo (`/play`, crews, stencils, wallet, big screen) checked at 1440×900 and 390×844 with no overflow/errors. **`/live` reads the real Arbitrum Sepolia deployment via viem**: live walls, season countdown, pools, on-chain templates, crews, stroke events; wallet connect + injected-wallet transactions for create/join crew, faucet, mint test USDG, buy paint, spray, sponsor pool, claim royalties. Public `/live` verified headlessly with **live chain reads and writes**: an injected EIP-1193 wallet-signed 4 real transactions through the UI buttons (mint 5 test USDG, buy 1,000 paint, spray free Estrela on República, sponsor República with 1 USDG) with 0 console errors; tx hashes in `docs/DEPLOYMENTS.md` §5.1. A quick manual click-through with a real MetaMask/Rabby extension is still recommended before recording the video. |
| Indexer | TypeScript build passes; running against the Arbitrum Sepolia deployment it indexes crews, 10 templates, season, pool, walls and stroke events (`/state`, `/walls`, `/events` verified). |

### Arbitrum Sepolia deployment (chain `421614`, 2026-12-28)

> **Stylus activation is paused protocol-wide.** On 2026-10-02 the Arbitrum Security Council paused new Stylus activations on Arbitrum One/Nova; Arbitrum Sepolia followed. `cargo stylus deploy` on Sepolia fails with `Stylus activations appear to be paused on this chain (activation gas charge is 18446744073709551615)`. The Rust/Stylus engine remains in [`stylus/`](stylus) (14 tests, WASM built) and is ready to activate once the pause lifts; the live testnet deployment uses [`WallEngineSolidity.sol`](contracts/src/WallEngineSolidity.sol), a 1:1 Solidity implementation of the same `IWallEngine` ABI, packing, pricing, tie-breaking and SVG.

| Contract | Address |
|---|---|
| `WallEngineSolidity` | `0x128D2773f42644E3D445F00e7DD19BC445AB903F` |
| `MockUSDG` (6-dec test USDG) | `0xbE3048aB9F3867D5a7Fd21cCED2f115d7DdD2ED0` |
| `PaintShop` | `0xfCE1e5cF623055b38CFb5BebEF00906C2f5c379A` |
| `CrewRegistry` | `0x9a9FDC380fd931f7247748F24B122f8352CE7BFe` |
| `TemplateRegistry` | `0x3492086577B012DCE918918ec70f14979FC8974A` |
| `SeasonManager` | `0xdf460b152062C990aB26D2f750f358f9aa6Ed978` |
| `PixoGame` | `0xBD8A2b63F75Fb6Dc3784130E3a6E641b90250D1B` |

Deployer / owner / treasury / artist: `0x47193859ec1a551543f5D70B4D7Cd693731e9aaD`.

**Live smoke test (real transactions on Arbitrum Sepolia):** created crew “Bloco do Sul”, claimed daily paint, minted 5 MockUSDG, approved PaintShop/TemplateRegistry/SeasonManager, bought 1 USDG of paint, sprayed free stencil #1 (Moldura) and paid stencil #6 (Cruz, 0.25 USDG royalty), creator claimed the royalty, and sponsored the Sé district pool with 2 USDG. On-chain result: `crewOf(deployer)=1`, `topCrew(0)=1`, `controlShare(0,1)=25`, `paintBalance=1075`, `pools(1,0)=2 USDG`, template #6 `uses=1`.

Sample tx hashes:
- `paint` free Moldura: `0xea3015619169d4af321b2cbef2d4ccadf4edb7f1eeb18bee77551fd598a59b26`
- `paint` paid Cruz: `0x58c54d22ca4a90e5e099594f0b7d5b1d260103898cd69ed87c40b4f226403bef`
- `buyPaint`: `0x68daff398ce0888d27b98ec329b8c6741b48c2626914adabe1b50cd008793e8a`
- `sponsorPool`: `0xaa4e588ba7e5f5db781d5aa7ab34bb149b361e86dd381c86af468e269bc50f00`
- Full deployment + smoke log: [`docs/DEPLOYMENTS.md`](docs/DEPLOYMENTS.md).

Still open: public indexer hosting (optional — web reads chain directly), manual wallet-extension E2E on the live domain, Arbiscan UI verification (Sourcify exact match already done), Arbitrum One mainnet deployment (needs budget; Stylus activation remains paused), Safe multisig ownership, demo video, X post, HackQuest submission.

### Quick start

```bash
# 1) Stylus engine (Linux / WSL recommended)
cd stylus
cargo test
cargo build --release --target wasm32-unknown-unknown

# 2) Solidity contracts
cd ../contracts
forge test                     # 92 tests
# local anvil end-to-end deploy (from repo root):
bash scripts/test-deploy-local.sh
# live Arbitrum Sepolia deploy / verify / smoke (needs .secrets/deployer.key with test ETH):
bash scripts/deploy-sepolia.sh
bash scripts/verify-deployment.sh
bash scripts/smoke-sepolia.sh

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

**Done:** Arbitrum Sepolia deployment (`deployments/421614.json`), Sourcify verification of all 7 contracts, live smoke test with 11 transactions, live indexer verification.

**Next:**
1. Run a manual MetaMask pass on https://wangchenghaois.github.io/pixo/live/ and record the 3-minute demo. (Indexer hosting on Render is optional — `/live` reads the chain directly.)
2. Re-deploy the Stylus `WallEngine` as soon as Stylus activations resume, or extend to Arbitrum One / Robinhood Chain when funded and unblocked. `WallEngineSolidity` exposes the identical `IWallEngine` ABI, so only the engine address changes.
3. Verify on Arbiscan (Sourcify exact match already done; an Etherscan API key is needed for Arbiscan UI verification), and transfer ownership to a Safe multisig.
4. Publish the X thread and submit the HackQuest project page with the live links before **2027-02-28 23:59 São Paulo time**.

Known limitations and trust assumptions are documented in [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md). This code is an unaudited hackathon prototype.

## License

[MIT](LICENSE)
