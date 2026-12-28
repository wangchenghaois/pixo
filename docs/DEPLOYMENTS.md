# Deployment Runbook

> Current status: the full stack has been verified on a local **anvil** chain only. Arbitrum Sepolia / Arbitrum One deployment is pending a funded deploy key. Do not treat any address below as a live deployment.

## 1. Addresses & networks

| Item | Value |
|---|---|
| Arbitrum One chain id | `42161` |
| Arbitrum Sepolia chain id | `421614` |
| Paxos USDG on Arbitrum One | `0x004B506865409877C9fA29bfb1ebA929984B9bbC` (6 decimals, native) |
| USDG on Arbitrum Sepolia | not natively issued — use `MockUSDG` (same 6-decimal ERC-20 interface) |

Robinhood Chain (`4663`, Arbitrum Nitro stack, native USDG `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`, Stylus supported) is a possible later deployment target; the MVP targets Arbitrum One.

## 2. Prerequisites

- Rust + `wasm32-unknown-unknown` target and `cargo-stylus` (in WSL/Linux: `cargo install cargo-stylus --locked`).
- Foundry (`forge`, `cast`) — `scripts/install-foundry-wsl.sh` installs v1.11.0 into WSL.
- Deployer EOA with ETH on the target chain. Keep the private key in a file (`chmod 600`), never in git.
- For mainnet: a small USDG balance later for seeded sponsor pools (optional) and a Safe/multisig address for `ADMIN`.

## 3. Step 1 — deploy the Stylus `WallEngine`

`WallEngine`'s constructor takes `owner: address` (the one-time admin allowed to call `setGame`). Pass the same deployer address you will use for the Solidity script, so the script can bind the game contract.

```bash
cd stylus
cargo stylus check --endpoint https://sepolia-rollup.arbitrum.io/rpc
cargo stylus deploy \
  --endpoint https://sepolia-rollup.arbitrum.io/rpc \
  --private-key-path ../.secrets/deployer.key \
  --constructor-args 0xYourDeployerAddress \
  --no-verify
```

- `--private-key-path` avoids exposing the key in shell history.
- `--no-verify` skips the Docker reproducible build check for the hackathon; for production run with verification enabled.
- Save the printed contract address as `WALL_ENGINE_ADDRESS`.
- The engine cannot be written to until `setGame(pixoGame)` is called (the forge script does this in step 2).

Mainnet: replace the endpoint with `https://arb1.arbitrum.io/rpc`.

## 4. Step 2 — deploy Solidity stack with Foundry

```bash
cd contracts
cp .env.example .env    # fill PRIVATE_KEY, WALL_ENGINE_ADDRESS; never commit .env
source .env             # or export variables in your shell

# Optional dry run (simulation only)
forge script script/Deploy.s.sol:Deploy --rpc-url https://sepolia-rollup.arbitrum.io/rpc -vv

# Broadcast
forge script script/Deploy.s.sol:Deploy \
  --rpc-url https://sepolia-rollup.arbitrum.io/rpc \
  --broadcast \
  --verify \
  --etherscan-api-key $ARBISCAN_API_KEY
```

What `Deploy.s.sol` does, in order:

1. Resolves `USDG_ADDRESS`: uses the env value if set; otherwise real USDG on chain `42161`; otherwise deploys `MockUSDG` (local anvil).
2. Resolves the wall engine: uses `WALL_ENGINE_ADDRESS`; only on local chains can it auto-deploy `MockWallEngine` (on 42161/421614 a missing address reverts).
3. Deploys `PaintShop(usdg, treasury)`, `CrewRegistry`, `TemplateRegistry(usdg)`, `SeasonManager(wallEngine, crewRegistry, usdg)`, `PixoGame(wallEngine, paintShop, crewRegistry, templateRegistry, seasonManager)`.
4. Wires permissions: `paintShop.setSpender(pixoGame, true)`, `templateRegistry.setGame(pixoGame)`, `seasonManager.setGame(pixoGame)`, `IWallEngineAdmin(wallEngine).setGame(pixoGame)` (deployer must be the engine owner).
5. Mints 10 official templates (`ARTIST_ADDRESS` receives royalties; default = deployer).
6. Calls `pixoGame.startSeason(SEASON_DURATION)` (default 7 days) unless `START_SEASON=false` — this resets all walls.
7. Transfers ownership of all five Solidity contracts to `ADMIN` if set (recommended: Safe multisig).
8. Writes `deployments/<chainId>.json` with all addresses, template count and season info.

### Environment variables

| Variable | Required | Notes |
|---|---|---|
| `PRIVATE_KEY` | yes | Deployer key; also needs to be the `WallEngine` owner for `setGame` |
| `WALL_ENGINE_ADDRESS` | yes on 42161/421614 | From step 1 |
| `USDG_ADDRESS` | no | Empty → real USDG on 42161, MockUSDG elsewhere |
| `TREASURY` | no | Paint-pack revenue receiver (default deployer) |
| `ADMIN` | recommended | Receives ownership at the end (e.g., team Safe) |
| `ARTIST_ADDRESS` | no | Built-in template royalty receiver (default deployer) |
| `SEASON_DURATION` | no | Seconds; default `604800` (7 days); must be 3600..2592000 |
| `START_SEASON` | no | `true` default |

### Local anvil verification (already run)

```bash
bash scripts/test-deploy-local.sh
```

Observed local deployment (chain `31337`, deterministic anvil account #0, **local only**):

| Contract | Address |
|---|---|
| MockWallEngine | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| MockUSDG | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| PaintShop | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| CrewRegistry | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` |
| TemplateRegistry | `0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9` |
| SeasonManager | `0x5FC8d32690cc91D4c39d9d3abcBD16989F875707` |
| PixoGame | `0x0165878A594ca255338adfa4d48449f69242Eb8F` |

Script output: 10 templates seeded, season 1 started, deployment JSON written to `contracts/deployments/31337.json`.

## 5. Step 3 — post-deploy checks

```bash
# On the target chain, with RPC and addresses from deployments/<chainId>.json
cast call $PIXO_GAME "wallEngine()(address)"
cast call $WALL_ENGINE "game()(address)"          # must equal PixoGame
cast call $SEASON_MANAGER "activeSeasonId()(uint256)"
cast call $TEMPLATE_REGISTRY "templateCount()(uint256)"   # 10
cast call $USDG "balanceOf(address)(uint256)" $TREASURY   # after first pack purchase
```

- Verify source code on Arbiscan (the `--verify` flag, or `forge verify-contract`).
- Publish the ABI of `WallEngine` (from `cargo run --features export-abi`).
- Transfer remaining privileged roles (engine is already immutable except one-time `setGame`; the Solidity contracts' owner should be `ADMIN`).
- Record all addresses and tx hashes in `deployments/<chainId>.json` and in the README/SUBMISSION docs.

## 6. Step 4 — wire the frontend & indexer (next engineering step)

The current web app runs in local demo mode only. To go live:

1. **Web**: add a chain adapter (viem/wagmi or embedded wallet provider) that:
   - reads `wallWords(wallId)`, `topCrew`, `controlShares` from `WallEngine`;
   - reads `crewOf`, template list/approval from registries; season/pools from `SeasonManager`;
   - writes `PaintShop.buyPaint`, `TemplateRegistry.approve` (for paid stencils), `PixoGame.paint`, `CrewRegistry.createCrew/joinCrew`, `SeasonManager.sponsorPool/claimPrize`;
   - keeps the local demo provider as a fallback mode.
2. **Indexer**: set `PIXO_GAME_ADDRESS`, `CREW_REGISTRY_ADDRESS`, `TEMPLATE_REGISTRY_ADDRESS`, `SEASON_MANAGER_ADDRESS`, `WALL_ENGINE_ADDRESS`, `START_BLOCK`, and `RPC_URL`; point the frontend feed at `/state` / `/events`.
3. **Hosting**: Vercel (web), Railway/Fly/Render (indexer) or run the indexer as a cron/worker.

## 7. Gas & budget notes

- Arbitrum gas is cheap, but an 8-wall reset writes up to 512 slots per season start (only non-zero slots are cleared) — estimate and keep a small ETH buffer (local deploy estimate ≈ 0.024 ETH on anvil at 2 gwei-equivalent; Arbitrum L2 fees are much lower in practice).
- USDC/USDG amounts: mainnet USDG uses 6 decimals. Seed sponsor pools are optional; start with small amounts (e.g. 5–25 USDG per district).
- Stylus deployment costs include WASM upload + activation (paid in ETH on Arbitrum).

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `GameAlreadySet` when calling `setGame` | The engine was already bound; redeploy a fresh engine or reuse the existing game binding |
| Forge script reverts at `setGame` with `NotOwner` | The `PRIVATE_KEY` used for the script is not the `owner` passed to the engine constructor |
| `WALL_ENGINE_ADDRESS is required on Arbitrum One / Sepolia` | Export `WALL_ENGINE_ADDRESS` after step 1 |
| Stylus build fails in `stylus-proc` with `syn` mismatch | Keep `alloy-sol-types = "=1.7.3"`, `alloy-primitives = "=1.8.1"` and `Cargo.lock` unchanged (see TESTING.md) |
| `cargo stylus check` unavailable | Linux/WSL required; install with `cargo install cargo-stylus --locked` |
| Anvil window: `forge` can't find solc | Forge auto-downloads solc 0.8.28; ensure network access |
