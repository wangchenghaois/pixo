#!/usr/bin/env bash
# Reads a deployments/<chainId>.json file and checks the live contracts over RPC.
# Usage: bash scripts/verify-deployment.sh [path/to/deployment.json]
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RPC_URL="${RPC_URL:-https://sepolia-rollup.arbitrum.io/rpc}"
CHAIN_ID="${CHAIN_ID:-421614}"
FILE="${1:-$ROOT/contracts/deployments/${CHAIN_ID}.json}"

get() {
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$FILE" "$1"
}

WALL="$(get wallEngine)"
GAME="$(get pixoGame)"
SEASONS="$(get seasonManager)"
TEMPLATES="$(get templateRegistry)"
USDG="$(get usdg)"
SHOP="$(get paintShop)"

echo "deployment file : $FILE"
echo "chain / engine  : $(get chainId) / $(get engineType)"
echo "wallEngine      : $WALL"
echo "pixoGame        : $GAME"
echo "usdg            : $USDG"
echo
echo "wallEngine.game()               = $(cast call "$WALL" 'game()(address)' --rpc-url "$RPC_URL")"
echo "wallEngine.owner()              = $(cast call "$WALL" 'owner()(address)' --rpc-url "$RPC_URL")"
echo "pixoGame.owner()                = $(cast call "$GAME" 'owner()(address)' --rpc-url "$RPC_URL")"
echo "seasonManager.currentSeasonId() = $(cast call "$SEASONS" 'currentSeasonId()(uint256)' --rpc-url "$RPC_URL")"
echo "seasonManager.activeSeasonId()  = $(cast call "$SEASONS" 'activeSeasonId()(uint256)' --rpc-url "$RPC_URL")"
echo "templateRegistry.templateCount()= $(cast call "$TEMPLATES" 'templateCount()(uint256)' --rpc-url "$RPC_URL")"
echo "usdg.name() / decimals()        = $(cast call "$USDG" 'name()(string)' --rpc-url "$RPC_URL") / $(cast call "$USDG" 'decimals()(uint8)' --rpc-url "$RPC_URL")"
echo "paintShop.treasury()            = $(cast call "$SHOP" 'treasury()(address)' --rpc-url "$RPC_URL")"
echo "wallEngine.topCrew(0)           = $(cast call "$WALL" 'topCrew(uint256)(uint32)' 0 --rpc-url "$RPC_URL")"
echo "pixoGame bytecode size (bytes)  = $(( $(cast code "$GAME" --rpc-url "$RPC_URL" | wc -c) / 2 - 1 ))"
