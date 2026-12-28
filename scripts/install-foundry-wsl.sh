#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$HOME/.foundry/bin"
cd /tmp
URL="https://github.com/foundry-rs/foundry/releases/download/v1.11.0/foundry_v1.11.0_linux_amd64.tar.gz"
echo "downloading $URL"
curl -fL --retry 5 --retry-delay 2 --connect-timeout 20 --max-time 300 -o foundry.tar.gz "$URL"
tar -xzf foundry.tar.gz -C "$HOME/.foundry/bin"
chmod +x "$HOME/.foundry/bin/forge" "$HOME/.foundry/bin/cast" "$HOME/.foundry/bin/anvil" "$HOME/.foundry/bin/chisel" 2>/dev/null || true
ls -la "$HOME/.foundry/bin" | head
"$HOME/.foundry/bin/forge" --version
