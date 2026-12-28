#!/usr/bin/env bash
# Verifies the Arbitrum Sepolia deployment on Sourcify (no API key required).
# Usage (WSL/Linux): bash scripts/verify-sourcify.sh
set -uo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/contracts"
D="deployments/421614.json"
CHAIN_ID=421614

get() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$D" "$1"; }

OWNER="$(get admin)"
WALL="$(get wallEngine)"
USDG="$(get usdg)"
TREASURY="$(get treasury)"
SHOP="$(get paintShop)"
CREWS="$(get crewRegistry)"
TEMPLATES="$(get templateRegistry)"
SEASONS="$(get seasonManager)"
GAME="$(get pixoGame)"

verify() {
  local label="$1" address="$2" contract="$3"; shift 3
  echo "--- verifying $label ($address)"
  if forge verify-contract --chain "$CHAIN_ID" --verifier sourcify "$address" "$contract" "$@" 2>&1 | tail -4; then
    true
  else
    echo "verification call failed for $label"
  fi
}

verify "WallEngineSolidity" "$WALL" "src/WallEngineSolidity.sol:WallEngineSolidity" \
  --constructor-args "$(cast abi-encode 'constructor(address)' "$OWNER")"
verify "MockUSDG" "$USDG" "src/mocks/MockUSDG.sol:MockUSDG"
verify "PaintShop" "$SHOP" "src/PaintShop.sol:PaintShop" \
  --constructor-args "$(cast abi-encode 'constructor(address,address)' "$USDG" "$TREASURY")"
verify "CrewRegistry" "$CREWS" "src/CrewRegistry.sol:CrewRegistry"
verify "TemplateRegistry" "$TEMPLATES" "src/TemplateRegistry.sol:TemplateRegistry" \
  --constructor-args "$(cast abi-encode 'constructor(address)' "$USDG")"
verify "SeasonManager" "$SEASONS" "src/SeasonManager.sol:SeasonManager" \
  --constructor-args "$(cast abi-encode 'constructor(address,address,address)' "$WALL" "$CREWS" "$USDG")"
verify "PixoGame" "$GAME" "src/PixoGame.sol:PixoGame" \
  --constructor-args "$(cast abi-encode 'constructor(address,address,address,address,address)' "$WALL" "$SHOP" "$CREWS" "$TEMPLATES" "$SEASONS")"
