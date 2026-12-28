# Submission Kit — Arbitrum Open House São Paulo

> Status snapshot: live on **Arbitrum Sepolia**, 7 contracts verified on Sourcify, smoke-tested with 11 real transactions, indexer live-verified, web app has a live `/live` mode (reads chain + injected-wallet writes). Remaining: public hosting, manual MetaMask pass, 3-min video, X thread, HackQuest submission.
>
> **Never claim unverified facts on stage.** Use only the addresses, hashes and numbers below.

## 1. One-liners & links

- **Name**: PIXO
- **Tagline**: Paint the city. Own the block.
- **Short description (≤ 300 chars)**:
  > PIXO is a São Paulo street-art turf-war game on Arbitrum. Crews spray stencils on on-chain district walls, cover rivals and fight for control. Paint, stencil royalties and sponsored prize pools settle in Paxos USDG. Built with a Stylus (Rust) engine and verified contracts.
- **Track**: Promising Products / product track (+ $30k milestone grants)
- **Links**:
  - Repo: **https://github.com/wangchenghaois/pixo**
  - Live app: **https://wangchenghaois.github.io/pixo/** → on-chain: **https://wangchenghaois.github.io/pixo/live/** · demo: **https://wangchenghaois.github.io/pixo/play/**
  - Indexer: `<Render URL>/state` (optional; local verified)
  - 3-minute video: `<YouTube/Loom URL>`
  - X thread: `<URL>`
  - Contracts: `contracts/deployments/421614.json`

## 2. The pitch

**Problem**
- São Paulo's pixação and street art is repainted constantly; artists rarely get durable credit or income.
- Crews compete for walls with no persistent record, score or prize structure.
- Brands want credible street-culture participation, not another logo banner.

**Solution**
- Eight district walls, each 32×32 cells, live fully on-chain. A cell packs a 12-bit crew id + 4-bit colour into 16 bits; 16 cells per `uint256`; 64 words per wall.
- Crews spray stencils (ERC-721 byte templates): blank cells cost 1 paint, own cells 1, rivals' cells 2. Cover rivals to flip district control.
- USDG is the money layer: buy paint packs, pay per-use stencil royalties, sponsor district prize pools. When a season ends, the leading crew's members claim the pool pro-rata by contribution via pull payments.
- A Rust `WallEngine` is implemented on Stylus (14 tests, WASM built, ABI exported). Because new **Stylus activations are paused protocol-wide** on Arbitrum One/Nova/Sepolia since 2026-10-02, the live testnet deployment runs **`WallEngineSolidity`**, a 1:1 Solidity implementation of the same `IWallEngine` (same packing, pricing, tie-breaking, SVG, 15 tests incl. fuzz). Swapping to the Stylus engine once activations resume requires only a new engine address — no other contract changes.

## 3. Live deployment — Arbitrum Sepolia (`421614`)

| Contract | Address |
|---|---|
| `WallEngineSolidity` | `0x128D2773f42644E3D445F00e7DD19BC445AB903F` |
| `MockUSDG` (6 decimals) | `0xbE3048aB9F3867D5a7Fd21cCED2f115d7DdD2ED0` |
| `PaintShop` | `0xfCE1e5cF623055b38CFb5BebEF00906C2f5c379A` |
| `CrewRegistry` | `0x9a9FDC380fd931f7247748F24B122f8352CE7BFe` |
| `TemplateRegistry` | `0x3492086577B012DCE918918ec70f14979FC8974A` |
| `SeasonManager` | `0xdf460b152062C990aB26D2f750f358f9aa6Ed978` |
| `PixoGame` | `0xBD8A2b63F75Fb6Dc3784130E3a6E641b90250D1B` |

- Deployer / owner / treasury / artist: `0x47193859ec1a551543f5D70B4D7Cd693731e9aaD`
- All 7 contracts: **Sourcify exact match** (creation + runtime).
- Season 1 active (7 days), 10 official templates seeded.
- **Live smoke test (11 real txs)**: created crew “Bloco do Sul”; claimed daily paint; minted 5 MockUSDG; approved spenders; bought 1 USDG of paint; sprayed free Moldura and paid Cruz (0.25 USDG royalty) on Sé; creator claimed royalty; sponsored Sé pool with 2 USDG.
  - Paint tx (free stencil): `0xea3015619169d4af321b2cbef2d4ccadf4edb7f1eeb18bee77551fd598a59b26`
  - Paint tx (paid stencil): `0x58c54d22ca4a90e5e099594f0b7d5b1d260103898cd69ed87c40b4f226403bef`
  - Buy paint tx: `0x68daff398ce0888d27b98ec329b8c6741b48c2626914adabe1b50cd008793e8a`
  - Sponsor pool tx: `0xaa4e588ba7e5f5db781d5aa7ab34bb149b361e86dd381c86af468e269bc50f00`
- Resulting state: `crewOf(deployer)=1`, `topCrew(0)=1`, `controlShare(0,1)=25`, `paintBalance=1075`, `pools(1,0)=2 USDG`, template #6 `uses=1`, deployer `3.0 MockUSDG`.
- Full tx list and reproduction scripts: `docs/DEPLOYMENTS.md`.

## 4. How PIXO maps to the judging criteria

| Criterion | PIXO answer |
|---|---|
| Deployed on Arbitrum | Live on Arbitrum Sepolia (`421614`); built for Arbitrum One (`42161`); deploy script defaults to real Paxos USDG on mainnet |
| Smart contract quality | Rust + Solidity split with clear responsibilities; 92 Foundry + 14 Rust tests; fuzz + invariant tests; reentrancy guards; CEI; pull payments; SafeERC20; custom errors; Sourcify exact-match verified |
| Product-market fit | Local street culture + crews + creators + brand sponsors; daily free paint drives retention; weekly seasons, district control, leaderboard; live on-chain mode already usable |
| Innovation & creativity | Pixação-inspired district walls; packed 16-bit cells; Stylus Rust engine (ready) + identical Solidity fallback during protocol pause; stencil ERC-721 royalties; contributed USDG pools |
| Real problem | Durable provenance and monetisation for street artists; transparent crew prize splits; authentic brand-sponsored cultural competition |
| USDG integration | Three live USDG flows: paint packs, stencil royalties, sponsor prize pools; Arbitrum One USDG `0x004B506865409877C9fA29bfb1ebA929984B9bbC` |

## 5. Three-minute demo video script

| Time | Shot | Voiceover |
|---|---|---|
| 0:00–0:20 | São Paulo street walls / PIXO landing | “Every week São Paulo's walls are painted, covered and erased. The artists get no credit and no income. The crews get no score.” |
| 0:20–0:35 | Landing + `/live` page | “PIXO is an on-chain turf war on Arbitrum. Crews spray stencils, cover rivals and fight for district control — settled in Paxos USDG.” |
| 0:35–1:20 | `/live`: connect MetaMask, create/join crew, claim 100 paint, mint 5 test USDG, select Sé + stencil, move ghost, hit **Spray on-chain**, show MetaMask confirm, wall updates | “Connect any EVM wallet on Arbitrum Sepolia. Join a crew, claim daily paint, mint test USDG and spray. Every wall is read straight from the chain.” |
| 1:20–1:45 | Arbiscan/Sourcify tab: show `PixoGame` + spray tx hash, then `/state` indexer output | “Under the hood, PixoGame quotes the wall engine, spends paint, pays the stencil creator's USDG royalty and writes the packed cells on-chain. All seven contracts are verified and indexed.” |
| 1:45–2:10 | `/rewards` or `/live` sponsor panel: buy paint, sponsor district pool; `/templates` | “USDG is the money layer: one dollar buys a thousand paint, creators earn per-use royalties, and brands sponsor district pools. Winners claim pro-rata by contribution.” |
| 2:10–2:35 | Code/tests (`forge test`, `cargo test`) + note on Stylus | “The Rust Stylus engine is written, tested and ready. New Stylus activations are paused on Arbitrum right now, so the live testnet uses a 1:1 Solidity engine with the same ABI and rules — swapping back is one address.” |
| 2:35–2:55 | Real numbers from the deployment + roadmap | “Live on Arbitrum Sepolia today: 7 verified contracts, 11-transaction smoke test, 92 contract tests. Next: brands, artists and Season 1 on Arbitrum One.” |
| 2:55–3:00 | Logo, repo and app URL | “PIXO. Paint the city. Own the block.” |

**Recording checklist**: 1080p, clear audio, show a real tx hash + explorer page, no placeholder links, ≤ 3:00. If the public hosting isn't done yet, record against `http://localhost:3030/live` but publish the hosted URL in the description once ready.

## 6. X post / thread draft

1. `São Paulo's walls get repainted every week. The artists get nothing. We built PIXO so crews can fight for districts on-chain — and get paid in USDG. Live on Arbitrum Sepolia today. @arbitrum @HackQuest_`
2. `How it works: 8 districts. Every wall is 32×32 cells packed into 64 uint256 words. Spray stencils, cover rivals (costs 2× paint), lead the district when the season ends.`
3. `The wall engine was written in Rust for Stylus. New Stylus activations are paused on Arbitrum right now, so the live testnet runs a 1:1 Solidity engine with the same ABI — ready to flip back to the Rust engine when activation resumes.`
4. `Every dollar is USDG (MockUSDG on Sepolia): buy paint packs, pay stencil royalties to creators, sponsor district prize pools. Pull payments only. 7 contracts verified on Sourcify.`
5. `Open source: <repo> · Try live: <app>/live · 3-min demo: <video> · Built for Arbitrum Open House São Paulo.`
   - Attach a 15–30s screen recording or 4 screenshots: `/live` wall, MetaMask confirm, explorer tx, `/live` feed + pool.

## 7. Submission checklist

- [x] Stylus `WallEngine` implemented, tested (14 Rust tests), WASM built, ABI exported (activation paused protocol-wide)
- [x] `WallEngineSolidity` 1:1 fallback (15 tests) live on Arbitrum Sepolia
- [x] Solidity contracts implemented, tested (**92 Foundry tests**)
- [x] Local anvil + **Arbitrum Sepolia** deployment (`deployments/421614.json`)
- [x] **Sourcify exact-match verified** (all 7 contracts)
- [x] **Live smoke test**: 11 real transactions succeeded
- [x] Indexer live against the deployment; Docker + `render.yaml` ready
- [x] Web app: local demo + **`/live` on-chain mode** (viem reads + injected wallet writes); read-only live view verified headlessly at desktop + mobile
- [x] Docs: README, ARCHITECTURE, ECONOMY, THREAT_MODEL, TESTING, DEPLOYMENTS, HOSTING
- [x] Public GitHub repo pushed: **https://github.com/wangchenghaois/pixo** (`main` + `gh-pages`)
- [x] Public web app live on GitHub Pages: **https://wangchenghaois.github.io/pixo/** (verified headlessly: `/live` loads real chain data, 0 console errors / 0 failed requests, desktop + mobile)
- [ ] Host indexer publicly (optional — Render blueprint ready in `render.yaml`)
- [x] Public `/live` wallet write flow E2E passed (injected EIP-1193 provider, 4 real tx: mint test USDG, buy paint, spray on República, sponsor pool; 0 console errors). Optional manual MetaMask extension click-through still recommended before video recording.
- [ ] Arbiscan UI verification (needs Etherscan API key; Sourcify + Blockscout done)
- [ ] Transfer ownership to a Safe multisig; Arbitrum One mainnet deployment when budget allows
- [ ] Record and upload the 3-minute video
- [ ] Publish the X thread
- [ ] Create HackQuest project page, paste the links above, submit before **2027-02-28 23:59 São Paulo time** (2027-03-01 10:59 Beijing time)
- [ ] Keep all links live through judging (results around 2027-03-08)

## 8. $30,000 milestone grants application (draft)

| Milestone | Ask | Deliverables & evidence |
|---|---|---|
| M1 — Mainnet-ready MVP | $6,000 | Already live on Arbitrum Sepolia: 7 verified contracts, 92 + 14 tests, live `/live` UI + indexer. Next 30 days: 150 test wallets, 1,500 sprays, 20 crews, 25 community template submissions; static analysis + external audit |
| M2 — Arbitrum One + USDG launch | $10,000 | Source-verified Arbitrum One deployment with real USDG (paint packs, template royalties, ≥ 1 brand-sponsored district pool); 500 wallets, $2,000 USDG volume; Stylus engine activated once pause lifts |
| M3 — Growth & creator economy | $14,000 | 1,500 monthly active painters, 3 brand partners, $10,000 cumulative sponsored pools, 25 community templates earning USDG royalties, 30-day retention ≥ 25%, multisig governance, audit |

**Use of funds**: independent audit, mainnet gas/ops, artist template commissions, growth/events, infrastructure. Grants are at the Arbitrum Foundation's sole discretion; this is an application draft, not a promise of funding.

## 9. Team & contact

- Builder / team: `<fill names, roles, X/GitHub handles>`
- Contact: `<fill email or X>`
- Built for the Arbitrum Open House São Paulo Online Buildathon (submission window 2027-02-08 → 2027-02-28, São Paulo time).
