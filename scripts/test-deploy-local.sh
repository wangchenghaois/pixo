#!/usr/bin/env bash
# Starts a throwaway local anvil node and runs the full Deploy script against it.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/contracts"

RPC_PORT="${RPC_PORT:-8546}"
RPC_URL="http://127.0.0.1:${RPC_PORT}"
# anvil's deterministic account #0 (never use on a real network).
export PRIVATE_KEY="${PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"

anvil --silent --port "$RPC_PORT" > /tmp/pixo-anvil.log 2>&1 &
ANVIL_PID=$!
trap 'kill "$ANVIL_PID" 2>/dev/null || true' EXIT

for _ in $(seq 1 40); do
  if cast block-number --rpc-url "$RPC_URL" >/dev/null 2>&1; then break; fi
  sleep 0.25
done

forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC_URL" --broadcast -vv
