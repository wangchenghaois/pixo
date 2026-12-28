# PIXO Threat Model & Security Notes

> Status: **unaudited hackathon prototype**. This document lists assets, trust assumptions, known threats and what is implemented vs. what remains for production.

## 1. Assets

| Asset | Where | Risk if compromised |
|---|---|---|
| Player paint credits | `PaintShop.paintBalance` | Stolen paint allows free spraying |
| USDG in escrow | `SeasonManager` (prize pools), `TemplateRegistry` (royalty balances) | Loss of sponsor/creator funds |
| Right to settle seasons / start seasons / pause | `PixoGame`, `SeasonManager` owner | Griefing, premature resets, frozen gameplay |
| Wall state | `WallEngine` storage | Corrupted art, ownership, champions |
| Template approvals & crew moderation | `TemplateRegistry` owner, `CrewRegistry` owner | Inappropriate content, abusive names |
| Deployer / owner keys | Off-chain | Full admin compromise |

## 2. Actors & trust assumptions

- **Owner / admin** (deployer, intended to be transferred to a Safe multisig): can pause `PixoGame`, start seasons, add/remove spenders, set treasury, approve templates, deactivate crews, transfer ownership, sweep unallocated blank-wall pools. Trusted for the MVP; production requires multisig + timelock and/or narrower permissions.
- **`PixoGame` contract**: the only address allowed to mutate walls and record contributions; trusted by construction.
- **Paxos USDG token**: standard ERC-20 with 6 decimals and issuer controls (freeze/wipe/upgrade by Paxos). We assume it behaves as a non-fee-on-transfer ERC-20. Issuer freeze/blacklist is an external risk outside PIXO's control; pull payments limit blast radius to the affected account.
- **RPC / indexer**: read-only convenience. Frontend reads can fall back to direct RPC; on-chain state is authoritative.
- **Off-chain frontend demo**: localStorage only, explicitly labelled; no wallet keys, no real funds, no security claims.

## 3. Threats & mitigations

| Threat | Impact | Mitigation in code | Residual risk |
|---|---|---|---|
| Reentrancy via token/NFT callbacks | Fund drain / inconsistent state | `ReentrancyGuard` on `buyPaint`, `createTemplate`, `mintBuiltin`, `useTemplate`, `claimRoyalty`, `sponsorPool`, `settleSeason`, `claimPrize`, `sweepUnallocated`, `PixoGame.paint`; checks-effects-interactions; state updated before external calls | New integrations must keep guards |
| Unauthorised wall writes | Vandalised state | `WallEngine.paint`/`resetWall` require `msg.sender == game`; `game` is zero until owner calls one-time `setGame` | Owner key compromise |
| Fake quotes / cost mismatch | Underpaying paint | `PixoGame` re-validates after engine returns and compares cost; paint is spent before paint call (reverts atomically if anything fails) | Stylus engine bug |
| Paint double-spend / accounting drift | Free paint | Credits are a single storage mapping; `spendPaint` only callable by allowlisted spender (`PixoGame`); reverts on insufficient balance | Owner adding a malicious spender |
| Template royalty bypass | Creator underpaid | Royalty handled inside `TemplateRegistry.useTemplate` called by `PixoGame` before wall mutation; unapproved templates rejected | Template not approved → unusable |
| Prize pool theft / double claim | Loss of sponsor funds | Champion snapshot by `settleSeason`; `prizeClaimed` set before transfer; score must be > 0; only champion crew scores count; `totalReserved` tracks obligations | Owner can `sweepUnallocated` only for walls with `championCrew == 0` |
| Reverting recipient blocks payouts | Frozen prizes | Pull payments (no loops over recipients) | None for payouts |
| Rounding dust / tiny shares | Dust stuck | `claimPrize` reverts `NothingToClaim` if share = 0; dust bounded by number of claimants (< 1 USDG base unit per claimant) | Dust remains in contract |
| Season reset while active / unsettled season | Lost scores / prizes | `startSeason` requires previous season settled, duration bounds 1h–30d; `PixoGame.startSeason` resets walls atomically with new season | Owner can delay starting next season |
| Stale walls winning without new contribution | Unclaimable / unfair pools | Walls reset every season; winner must have painted in the season | Gas cost of resetting 8 walls (bounded loop, only non-zero slots) |
| Griefing via huge templates / loops | Gas DoS | Max 8×8 template, bounds check, loops bounded by `width * height` ≤ 64; no unbounded arrays in user paths | — |
| Crew id overflow | Packing corruption | `CrewRegistry` rejects creation beyond id 4095; WallEngine validates `crewId` 1..4095 | — |
| Malicious / offensive art & names | Brand & legal risk | MVP only allows owner-approved / builtin templates; crew names limited 2–32 bytes + `setCrewActive`; UI/social filters off-chain | Official templates can still be used to cover art; owner moderation required |
| Spam / wash spraying | Economy distortion | Paint costs scale with area and enemy coverage; free faucet limited to 100/day; paid packs cost USDG | Sybil wallets can claim free paint; add proof-of-personhood / faucet budgets in production |
| USDG fee-on-transfer / non-standard token | Accounting mismatch | `PaintShop.buyPaint` checks treasury balance delta; other flows assume standard ERC-20 | If a non-standard USDG-like token is configured, sponsor/royalty accounting may revert |
| ERC-721 callback on create/mint | Reentrancy | `createTemplate`/`mintBuiltin` are `nonReentrant`; state written before `_safeMint` | Malicious creator contract can only revert its own mint |
| Owner compromise / rug | Full control | Transparent code, no proxy, immutable module addresses in `PixoGame`; recommended `ADMIN` = Safe multisig at deploy | Centralisation until governance/multisig is live |
| Key leakage in repo / shell history | Loss of deployer funds | `.env` ignored, `.env.example` only; docs recommend `--private-key-path` file with `chmod 600` | Operator discipline |
| Stylus/Solidity interface drift | Broken calls | ABI exported from Rust (`cargo run --features export-abi`) checked against `IWallEngine.sol`; mock tests exercise Solidity flow | Redeploy must re-verify ABI |

## 4. Invariants we test

1. `USDG.balanceOf(SeasonManager) ≥ totalReserved + unallocatedPoolRemaining`.
2. `USDG.balanceOf(TemplateRegistry) ≥ totalClaimable`.
3. `PaintShop.paintBalance` only changes through buy / claim / grant / spend; spend only by allowed spender.
4. `WallEngine`: every cell owner is either 0 or a valid crew id; `quote` and `paint` return identical `(cost, empty, own, enemy)` for the same pre-state.
5. Each claimant receives at most once per `(season, wall)`; total prizes paid ≤ total pools.
6. `startSeason` is only reachable through `PixoGame`, which resets all walls in the same transaction.
7. `WallEngine.setGame` succeeds at most once, only from `owner`, and never with the zero address.

Foundry tests cover 1–5 and 6–7 via unit/integration/fuzz tests (`contracts/test/`); Rust tests cover wall packing, boundary-crossing words, cost symmetry, tie-breaking, reset and access control (`stylus/src/lib.rs`).

## 5. Known limitations / not yet done

- **Not audited**; no independent security review or formal verification.
- **Owner powers are broad** (pause, season start, template approval, crew deactivation, sweeping unallocated pools). Production: transfer ownership to a multisig with timelock and split roles (moderator vs. treasury vs. season operator).
- **Frontend is not yet wired on-chain** (local demo only), so wallet-level threats (malicious dApps, signature phishing, session keys) are out of scope for this version.
- **Indexer is in-memory** (no persistence/reorg handling).
- **Paymaster / account abstraction** not implemented; friction and sponsored gas are future work.
- **No on-chain content filtering**: approved-template whitelist + crew deactivation are manual; a community template market would need staking/challenges and a reporting process.
- **Live testnet status**: Arbitrum Sepolia uses `WallEngineSolidity` because Stylus activations are paused (see `docs/DEPLOYMENTS.md` §2). The Solidity fallback has identical behaviour for the tested surface; the Rust engine has not yet been exercised on a live chain.
- **Testnet admin is the deployer EOA** (not a multisig yet); production must transfer ownership to a Safe + timelock and split roles.
- **Fixed economic constants**: parameters are compile-time constants; tuning requires redeploy.
- **Blockchain-level MEV/ordering**: sprays are public; Arbitrum sequencing risk is minimal but not mitigated with commit-reveal (not required for a territory game; last-move advantage exists in the final block before season end — consider a short settlement delay/randomness in future seasons).
- **Stylus-specific risk**: Stylus VM / SDK version compatibility; `Cargo.lock` pins `alloy-sol-types 1.7.3` and `syn-solidity 1.7.3` because newer syn-solidity (1.8+) requires syn 3 and breaks `stylus-proc 0.10.10`. Keep those pins until SDK update.

## 6. Reporting

This is a hackathon prototype with no production funds at risk. For any production pilot, run a third-party audit, transfer admin to a multisig, cap pools, and stage with testnet + small mainnet caps.
