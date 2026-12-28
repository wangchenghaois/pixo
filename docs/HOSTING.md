# Hosting & Publishing Runbook

Everything is ready to publish; the remaining steps need the builder's own accounts (GitHub, Vercel/Netlify, Render/Railway). No secrets belong in the repo.

## 0. What is hosted

| Piece | Where | Status |
|---|---|---|
| `web/` (Next.js 16) | **GitHub Pages** → https://wangchenghaois.github.io/pixo/ | **LIVE** (static export under `/pixo`; `/live` reads Arbitrum Sepolia directly via RPC) |
| Repo | **GitHub** → https://github.com/wangchenghaois/pixo | **LIVE** (public, main + gh-pages branches) |
| Contracts | Arbitrum Sepolia | **LIVE** (`contracts/deployments/421614.json`) |
| `indexer/` (Node + viem) | Render blueprint / Railway / Fly / Docker | Optional (the web app reads chain directly) |

### Updating the GitHub Pages site

The `gh-pages` branch contains the built static export (including `.nojekyll`). To republish after web changes:

```bash
cd web
GITHUB_PAGES=true NEXT_PUBLIC_BASE_PATH=/pixo pnpm build   # outputs web/out with basePath /pixo
# copy web/out/* into a clean temp git repo on branch gh-pages and force-push:
#   git push -f origin gh-pages
```

On Windows PowerShell: `$env:GITHUB_PAGES='true'; $env:NEXT_PUBLIC_BASE_PATH='/pixo'; pnpm build`. GitHub Pages auto-builds from `gh-pages` (source branch `gh-pages`, folder `/`). Normal `pnpm build` (no `GITHUB_PAGES`) still produces the regular Next server build for Vercel/local `pnpm start`.

## 0.1 Alternative: Vercel + Render

## 1. Push to GitHub

```powershell
cd D:\线上黑客松\pixo
git branch -M main
git remote add origin https://github.com/<your-username>/pixo.git
git push -u origin main
```

Create the empty public repo first (no README/.gitignore). Confirm `.secrets/` is not tracked:

```bash
git ls-files | grep -E '^\.secrets/|(^|/)\.env$'   # should print nothing
```

## 2. Deploy the indexer (Render or Railway)

### Option A — Render Blueprint

1. Render dashboard → **New → Blueprint** → connect the `pixo` repo.
2. Render reads `render.yaml` and proposes `pixo-indexer-sepolia` (Docker, root `indexer/`).
3. Deploy, then open `https://<service>.onrender.com/health` and `/state`.
4. Copy the public URL (e.g. `https://pixo-indexer-sepolia.onrender.com`).

### Option B — Railway / Fly / any Docker host

Build from `indexer/Dockerfile` (context `indexer/`) and set:

```
CHAIN_ID=421614
RPC_URL=https://sepolia-rollup.arbitrum.io/rpc
START_BLOCK=341730000
POLL_MS=5000
PIXO_GAME_ADDRESS=0xBD8A2b63F75Fb6Dc3784130E3a6E641b90250D1B
CREW_REGISTRY_ADDRESS=0x9a9FDC380fd931f7247748F24B122f8352CE7BFe
TEMPLATE_REGISTRY_ADDRESS=0x3492086577B012DCE918918ec70f14979FC8974A
SEASON_MANAGER_ADDRESS=0xdf460b152062C990aB26D2f750f358f9aa6Ed978
WALL_ENGINE_ADDRESS=0x128D2773f42644E3D445F00e7DD19BC445AB903F
```

`/health` should return `"rpcOk": true`; `/state` should show 10 templates, crew #1 “Bloco do Sul”, season 1, Sé pool 2 USDG and stroke events. The service has permissive CORS (`*`) so it can be queried from anywhere.

> The web page currently reads chain state directly from the RPC endpoint; the indexer API is an independent, public data feed (useful for dashboards, debugging and future real-time UI).

## 3. Deploy the web app (Vercel)

### Option A — Dashboard

1. Vercel → **Add New → Project** → import the `pixo` GitHub repo.
2. Root Directory: `web` (enable “Include source files outside the root directory” if prompted for `web`).
3. Framework preset: **Next.js** (auto-detected). Install `pnpm install`, Build `pnpm build`.
4. Optional env: `NEXT_PUBLIC_LIVE_RPC_URL` = your dedicated Arbitrum Sepolia RPC (public RPC works for demo).
5. Deploy → copy the production URL, e.g. `https://pixo-xxxx.vercel.app`.

### Option B — CLI

```bash
cd web
pnpm dlx vercel login       # opens browser, log in with your account
pnpm dlx vercel --prod      # follow prompts: link to project, root = web
```

### Option C — No-account quick preview (temporary)

For a short-lived public preview from the local machine (not for final submission):

```bash
cd web && pnpm build && pnpm start -p 3030
# in another terminal, if cloudflared is installed:
cloudflared tunnel --url http://localhost:3030
```

## 4. Post-deploy verification

1. Open `https://<web-url>/live`:
   - Live wall shows Sé with Moldura + Cruz (25 cells), leader “Bloco do Sul”, season countdown, Sé pool 2.00 USDG, 10 stencils, stroke feed with tx links.
   - Desktop + mobile (390 px) render with no horizontal scroll.
2. Test wallet flow with MetaMask / Rabby:
   - Click **Connect wallet** → wallet prompts to switch/add Arbitrum Sepolia (`0x66EEE`).
   - If the wallet has no Sepolia ETH, claim from OpenFaucet (`https://openfaucet.org/arbitrum-sepolia`) or another faucet. Gas is tiny (~0.00005 ETH per action).
   - Create or join a crew → **Claim 100 paint** → **Mint 5 test USDG** → (optional) **Buy 1,000 paint** → choose a stencil + position → **Spray on-chain** → approve USDG if the stencil has a royalty → confirm → wall + feed update after confirmation.
   - Sponsor the district with 1 USDG → pool increases.
3. Record final URLs in `docs/SUBMISSION.md` (live app, repo, indexer, video, X post) and update README badges/links.

## 5. Optional: custom domain & dedicated RPC

- Vercel → Project → Domains → add e.g. `pixo.example` and configure DNS.
- For reliable RPC, create a free dedicated Arbitrum Sepolia endpoint (Alchemy / QuickNode / Infura) and set `NEXT_PUBLIC_LIVE_RPC_URL` in Vercel before building. The public RPC `https://sepolia-rollup.arbitrum.io/rpc` is rate-limited and fine for a demo.
- If you want the indexer used in the UI, add a small fetch layer in `web` to call `${INDEXER_URL}/state` (future enhancement; current UI is chain-direct).

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| Vercel build cannot find `web` app | Ensure Root Directory = `web` in project settings |
| `/live` shows “Chain read failed” | Public RPC rate limit or network; set `NEXT_PUBLIC_LIVE_RPC_URL` to a dedicated endpoint and redeploy |
| Wallet button says “Wallet not detected” | Use a browser with MetaMask/Rabby installed; the read-only live wall still works without a wallet |
| Render deploy restarts cold | Free tier sleeps; first request wakes it up (`/health` takes a few seconds) |
| Indexer `/health` shows `rpcOk:false` | Wait for first poll; check RPC reachability and contract addresses in env |
| Need extra Sepolia ETH | OpenFaucet (`https://openfaucet.org/arbitrum-sepolia`) browser PoW or other Arbitrum Sepolia faucets |
