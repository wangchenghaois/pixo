#!/usr/bin/env bash
# Deploys the PIXO stack to Arbitrum Sepolia (chain 421614).
#
# - Reads the deployer key from .secrets/deployer.key (never printed).
# - Leaves USDG_ADDRESS empty -> deploys MockUSDG (Arbitrum Sepolia has no native USDG).
# - Leaves WALL_ENGINE_ADDRESS empty -> deploys WallEngineSolidity fallback, because new Stylus
#   activations are paused on Arbitrum chains since 2026-10-02.
#
# Optional overrides: RPC_URL, USDG_ADDRESS, WALL_ENGINE_ADDRESS, SEASON_DURATION, START_SEASON,
#                     TREASURY, ADMIN, ARTIST_ADDRESS, EXTRA_FORGE_ARGS.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/contracts"

RPC_URL="${RPC_URL:-https://sepolia-rollup.arbitrum.io/rpc}"
KEY_FILE="${KEY_FILE:-$ROOT/.secrets/deployer.key}"
if [ ! -f "$KEY_FILE" ]; then
  echo "missing key file: $KEY_FILE" >&2
  exit 1
fi
export PRIVATE_KEY="$(tr -d '\r\n' < "$KEY_FILE")"

# Be explicit: only pass through env vars that are actually set.
ENV_ARGS=()
for name in USDG_ADDRESS WALL_ENGINE_ADDRESS SEASON_DURATION START_SEASON TREASURY ADMIN ARTIST_ADDRESS; do
  if [ -n "${!name:-}" ]; then
    ENV_ARGS+=("$name=${!name}")
  fi
done

echo "[deploy-sepolia] RPC: $RPC_URL"
echo "[deploy-sepolia] key file: $KEY_FILE"
echo "[deploy-sepolia] env overrides: ${ENV_ARGS[*]:-none}"

# shellcheck disable=SC2086
forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$RPC_URL" \
  --broadcast \
  -vv \
  ${EXTRA_FORGE_ARGS:-}
