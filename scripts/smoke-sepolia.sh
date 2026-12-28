#!/usr/bin/env bash
# Live smoke test on Arbitrum Sepolia using the deployed stack in contracts/deployments/421614.json.
# Reads the deployer key from .secrets/deployer.key (never prints it).
# Uses the deployer address as a player: create crew -> daily paint -> MockUSDG -> buy paint ->
# free stencil -> paid stencil royalty -> claim royalty -> sponsor a district pool.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RPC_URL="${RPC_URL:-https://sepolia-rollup.arbitrum.io/rpc}"
D="$ROOT/contracts/deployments/421614.json"
KEY_FILE="${KEY_FILE:-$ROOT/.secrets/deployer.key}"
PK="$(tr -d '\r\n' < "$KEY_FILE")"
ME="${PLAYER_ADDRESS:-0x47193859ec1a551543f5D70B4D7Cd693731e9aaD}"

get() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$D" "$1"; }
GAME="$(get pixoGame)"
SHOP="$(get paintShop)"
TEMPLATES="$(get templateRegistry)"
SEASONS="$(get seasonManager)"
USDG="$(get usdg)"
WALL="$(get wallEngine)"
CREWS="$(get crewRegistry)"

send() {
  local label="$1"; shift
  local out
  if ! out=$(cast send --rpc-url "$RPC_URL" --private-key "$PK" --json "$@" 2>&1); then
    echo "FAILED [$label]: $out" >&2
    exit 1
  fi
  local hash
  hash=$(printf '%s' "$out" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("transactionHash", ""))')
  echo "ok  $label  tx=$hash"
}

MAX=0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff

send "createCrew(Bloco do Sul)" "$CREWS" "createCrew(string)" "Bloco do Sul"
send "claimDailyPaint" "$SHOP" "claimDailyPaint()"
send "MockUSDG.mint(5 USDG)" "$USDG" "mint(address,uint256)" "$ME" 5000000
send "approve PaintShop" "$USDG" "approve(address,uint256)" "$SHOP" "$MAX"
send "approve TemplateRegistry" "$USDG" "approve(address,uint256)" "$TEMPLATES" "$MAX"
send "approve SeasonManager" "$USDG" "approve(address,uint256)" "$SEASONS" "$MAX"
send "buyPaint(1 USDG)" "$SHOP" "buyPaint(uint256)" 1000000
send "paint free Moldura (template 1) on wall 0" "$GAME" "paint(uint8,uint256,uint32,uint32)" 0 1 0 0
send "paint paid Cruz (template 6, 0.25 USDG royalty) on wall 0" "$GAME" "paint(uint8,uint256,uint32,uint32)" 0 6 10 10
send "claimRoyalty (stencil creator)" "$TEMPLATES" "claimRoyalty()"
send "sponsorPool(wall 0, 2 USDG)" "$SEASONS" "sponsorPool(uint256,uint256)" 0 2000000

echo
echo "=== on-chain state ==="
echo "crewOf(deployer)            = $(cast call "$CREWS" 'crewOf(address)(uint32)' "$ME" --rpc-url "$RPC_URL")"
echo "paintBalance(deployer)      = $(cast call "$SHOP" 'paintBalance(address)(uint256)' "$ME" --rpc-url "$RPC_URL")"
echo "usdg.balanceOf(deployer)    = $(cast call "$USDG" 'balanceOf(address)(uint256)' "$ME" --rpc-url "$RPC_URL")"
echo "controlShare(0, crew 1)     = $(cast call "$WALL" 'controlShare(uint256,uint32)(uint32)' 0 1 --rpc-url "$RPC_URL")"
echo "topCrew(0)                  = $(cast call "$WALL" 'topCrew(uint256)(uint32)' 0 --rpc-url "$RPC_URL")"
echo "wallWord0 / wallWord1       = $(cast call "$WALL" 'wallWords(uint256)(uint256[])' 0 --rpc-url "$RPC_URL" | head -2 | tr '\n' ' ')"
echo "template 6 uses             = $(cast call "$TEMPLATES" 'getTemplate(uint256)((address,uint32,uint32,bytes,uint256,bool,bool,uint64))' 6 --rpc-url "$RPC_URL" | tail -1)"
echo "claimableRoyalties(deployer)= $(cast call "$TEMPLATES" 'claimableRoyalties(address)(uint256)' "$ME" --rpc-url "$RPC_URL")"
echo "season pool wall 0          = $(cast call "$SEASONS" 'pools(uint256,uint256)(uint256)' 1 0 --rpc-url "$RPC_URL")"
echo "deployer ETH left (wei)     = $(cast balance "$ME" --rpc-url "$RPC_URL")"
