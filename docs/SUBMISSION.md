# Submission Kit — Arbitrum Open House São Paulo

> Use this file to fill the HackQuest project page, record the 3-minute video and publish the X thread. Update statuses as items are completed; never claim unverified deployments or metrics.

## 1. One-liners

- **Name**: PIXO
- **Tagline**: Paint the city. Own the block.
- **Short description (≤ 300 chars)**: PIXO is a São Paulo street-art turf-war game on Arbitrum One. Crews spray Stylus-powered on-chain stencils, cover rivals and fight for district control. Paint packs, creator royalties and sponsored prize pools settle in Paxos USDG.
- **Track**: Promising Products / product track (plus $30k milestone grants)
- **Links** (fill before submitting):
  - Repo: `<public GitHub URL>`
  - Live app: `<Vercel URL>`
  - 3-minute video: `<YouTube/Loom URL>`
  - X post: `<URL>`
  - Contracts: `deployments/421614.json` / `deployments/42161.json`

## 2. The pitch

**Problem**
- São Paulo's pixação and street art disappears under repaint; artists rarely get durable credit or income.
- Crews compete for walls with no persistent record, score or prize structure.
- Brands want credible street-culture participation, not another logo banner.

**Solution**
- Eight district walls (32×32 cells each) live fully on-chain. Each cell is 16 bits (`crewId` 12 bits + colour 4 bits), 16 cells per `uint256`.
- Crews spray ERC-721 stencils; blank cells cost 1 paint, own cells 1, rivals' cells 2. Cover rivals to flip district control.
- USDG is the money layer: buy paint packs, pay stencil creator royalties, sponsor district prize pools. At season end, the winning crew's members claim their share pro-rata by contribution.
- A Rust `WallEngine` on Stylus handles packed storage, pricing, covering, control shares and on-chain SVG; Solidity handles crews, assets and pull-based USDG payments.

**Why it fits Arbitrum / judging criteria**
| Criterion | PIXO answer |
|---|---|
| Deployed on Arbitrum | Built for Arbitrum One (`42161`); Sepolia (`421614`) for testing; deploy script defaults to real USDG on Arbitrum One |
| Smart contract quality | Rust + Solidity split with clear responsibilities; 76 Foundry + 14 Rust tests; fuzz/invariant checks; reentrancy guards; CEI; pull payments; SafeERC20; custom errors; verified on Arbiscan at deploy |
| Product-market fit | Local street culture + crews + creators + brand sponsors; daily free paint drives retention; weekly seasons, district control, leaderboard |
| Innovation | Stylus-powered packed-wall engine + on-chain SVG; stencil ERC-721 royalties; skill-based district prize pools settled in USDG |
| Real problem | Durable provenance and monetisation for street artists; transparent team prize splits; authentic brand-sponsored cultural competition |
| USDG integration | Three real USDG flows: paint packs, template royalties, sponsor prize pools (Arbitrum One USDG `0x004B506865409877C9fA29bfb1ebA929984B9bbC`) |

## 3. Three-minute demo video script

| Time | Shot | Voiceover |
|---|---|---|
| 0:00–0:20 | São Paulo street walls / PIXO landing page | "Every day, São Paulo's walls are painted, covered and erased. The artists get no credit and no income. The crews get no score." |
| 0:20–0:35 | Landing hero + architecture graphic | "PIXO is an on-chain turf war on Arbitrum. Crews spray stencils, cover rivals and fight for district control. Built with a Rust Stylus engine, settled in Paxos USDG." |
| 0:35–1:10 | `/play`: join crew, daily paint, choose Sé + stencil, move ghost, Spray | "Connect with email, join a crew and claim daily paint. Pick a stencil, place it on the 32 by 32 wall and check the quote: one paint per blank or own cell, two for a rival's cell." |
| 1:10–1:35 | Explorer tx + USDG transfer (after frontend is chain-wired) | "Under the hood, PixoGame quotes the Stylus WallEngine, spends paint credits, pays the stencil creator's USDG royalty, then writes the packed cells on-chain." |
| 1:35–2:05 | `/rewards` + `/crews` + `/templates` | "USDG is the money layer: one dollar buys a thousand paint, creators earn per-use royalties, and brands sponsor district pools. Members of the winning crew claim pro-rata by contribution." |
| 2:05–2:30 | Code + tests (`forge test`, `cargo test`) + arbitrary contracts on Arbiscan | "The engine is 14 Rust tests and the contracts are 76 Foundry tests. Contracts are source-verified on Arbiscan and the admin is a multisig." (only say what is actually done at recording time) |
| 2:30–2:55 | Metrics slide + roadmap | "Today: X testers, Y sprays, Z crews. Next: Season 1 on Arbitrum One, artist partnerships, and brand-sponsored walls in São Paulo." (use real recorded numbers only) |
| 2:55–3:00 | Logo, repo and app URL | "PIXO. Paint the city. Own the block." |

**Recording checklist**: 1080p, clear audio, show real transaction hash and explorer page during the demo, no placeholder links, ≤ 3:00.

## 4. X post / thread draft

1. `São Paulo's walls get repainted every week. The artists get nothing. We built PIXO so crews can fight for districts on-chain — and get paid in USDG. @arbitrum @HackQuest_`
2. `How it works: 8 districts. Every wall is 32×32 cells packed into 64 uint256 words. Spray stencils, cover rivals (costs 2× paint), lead the district when the season ends.`
3. `The wall engine is written in Rust on @arbitrum Stylus: pricing, coverage, control shares and on-chain SVG — all computed on-chain.`
4. `Every dollar in PIXO is Paxos USDG on Arbitrum One: buy paint packs, pay stencil royalties to creators, sponsor district prize pools. Pull payments only.`
5. `Open source: <repo> · Try the prototype: <app> · 3-min demo: <video> · Built for Arbitrum Open House São Paulo.`
   - Attach 15–30s screen recording clip or 3–4 screenshots (landing, play wall, USDG flow, tests).

## 5. Submission checklist (update as work completes)

- [x] Stylus `WallEngine` implemented, tested (14 Rust tests), builds for WASM (activation paused at protocol level)
- [x] `WallEngineSolidity` 1:1 fallback implemented + tested (15 tests); live engine on Arbitrum Sepolia
- [x] Solidity contracts implemented, tested (**92 Foundry tests**)
- [x] Local anvil deployment verified end-to-end with deploy script
- [x] **Arbitrum Sepolia deployment live**: 7 contracts, 10 templates, season 1; addresses + tx hashes in `docs/DEPLOYMENTS.md`
- [x] **All 7 contracts Sourcify exact-match verified**
- [x] **Live smoke test succeeded**: 11 real transactions covering crew, faucet, MockUSDG, buy paint, free + paid spray, royalty claim, district pool sponsor
- [x] Web prototype (local demo mode) built and browser-checked at desktop + mobile; stale-state recovery hardened
- [x] Indexer built; verified live against the Sepolia deployment
- [x] Docs: README, ARCHITECTURE, ECONOMY, THREAT_MODEL, TESTING, DEPLOYMENTS
- [x] Frontend wired to contracts + wallet (`/live`: viem reads + injected wallet writes for crew/paint/USDG/spray/sponsor/royalty; live read-only view verified headlessly; manual MetaMask pass pending)
- [ ] Host web app + indexer publicly (Vercel/Railway or similar)
- [ ] Arbiscan UI verification (Sourcify + Blockscout done; needs Etherscan API key for Arbiscan)
- [ ] Transfer ownership to a Safe multisig; seed a small real USDG demo pool on Arbitrum One if budget allows
- [ ] Re-deploy the Stylus `WallEngine` once new activations resume (or document fallback in submission)
- [ ] Recruit testers, record real metrics in the video (no invented numbers)
- [ ] Record and upload 3-minute video
- [ ] Publish X thread and link it in the submission
- [ ] Create HackQuest project page with repo/app/video/X links and submit before **2027-02-28 23:59 São Paulo time** (2027-03-01 10:59 Beijing time)
- [ ] Keep all links live through judging (results around 2027-03-08)

## 6. $30,000 milestone grants application (draft)

| Milestone | Ask | Deliverables & evidence |
|---|---|---|
| M1 — Mainnet-ready MVP | $6,000 | Arbitrum Sepolia full loop live (wallet → USDG → spray → season settle → claim); 76 Foundry + 14 Rust tests + static analysis; 150 test wallets, 1,500 sprays, 20 crews, 25 community template submissions |
| M2 — Arbitrum One + USDG launch | $10,000 | Source-verified Arbitrum One deployment with real USDG; real paint pack purchases, template royalties and at least one brand-sponsored district pool; 500 wallets, $2,000 USDG volume |
| M3 — Growth & creator economy | $14,000 | 1,500 monthly active painters, 3 brand partners, $10,000 cumulative sponsored pools, 25 community templates earning USDG royalties, 30-day retention ≥ 25%, independent security audit |

**Use of funds**: independent audit, mainnet gas and operations, artist template commissions, growth/event activations, infrastructure (RPC, hosting, account abstraction paymaster). Grants are at the Arbitrum Foundation's sole discretion; this is an application draft, not a promise of funding.

## 7. Team & contact

- Solo builder / team: `<fill names, roles, X/GitHub handles>`
- Contact: `<fill email or X>`
- Built during the Arbitrum Open House São Paulo Online Buildathon (submission window 2027-02-08 → 2027-02-28, São Paulo time).
