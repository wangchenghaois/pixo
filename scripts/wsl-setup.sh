#!/usr/bin/env bash
# Sets up the Rust (Stylus) toolchain + Foundry inside WSL/Linux.
# Usage (from repo root in WSL): bash scripts/wsl-setup.sh
set -euo pipefail

if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable
fi
# shellcheck disable=SC1091
source "$HOME/.cargo/env"
rustup target add wasm32-unknown-unknown
echo "rust: $(rustc --version), cargo: $(cargo --version)"

# Foundry: foundryup downloads can be flaky behind some networks, so fall back to the
# latest GitHub release tarball (install-foundry-wsl.sh).
if [ ! -x "$HOME/.foundry/bin/forge" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  bash "$SCRIPT_DIR/install-foundry-wsl.sh"
fi
"$HOME/.foundry/bin/forge" --version

echo
echo "Optional Stylus CLI:"
echo "  source ~/.cargo/env && cargo install cargo-stylus --locked"
