"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createWalletClient, custom, type Address, type Hash, type WalletClient } from "viem";

import { TemplateGlyph } from "@/components/TemplateGlyph";
import { WallCanvas } from "@/components/WallCanvas";
import { DISTRICTS, TEMPLATES, TEMPLATE_BY_ID } from "@/lib/data";
import {
  clampAnchor,
  controlShares,
  formatCountdown,
  formatNumber,
  formatUsdg,
  quotePlacement,
  timeAgo,
} from "@/lib/game";
import {
  LIVE_ADDRESSES,
  LIVE_CHAIN_ID_HEX,
  LIVE_DEPLOY_BLOCK,
  LIVE_EXPLORER,
  LIVE_RPC_URL,
  TEMPLATE_IDS,
  crewRegistryAbi,
  decodeWallWords,
  explorerTx,
  livePublicClient,
  paintShopAbi,
  pixoGameAbi,
  readableTxError,
  seasonManagerAbi,
  shortAddr,
  templateRegistryAbi,
  toTemplateDef,
  usdgAbi,
  wallEngineAbi,
} from "@/lib/onchain";
import type { TemplateDef } from "@/lib/types";

const A = LIVE_ADDRESSES;
const WALL_COUNT = 8;
const MAX_APPROVAL = 2n ** 256n - 1n;

interface LiveSeason {
  id: number;
  startAt: number;
  endAt: number;
  settled: boolean;
  active: boolean;
}

interface LiveCrew {
  id: number;
  name: string;
  captain: string;
  active: boolean;
}

interface LiveEvent {
  id: string;
  painter: string;
  crewId: number;
  wallId: number;
  templateId: number;
  x: number;
  y: number;
  cost: number;
  cells: number;
  blockNumber: bigint;
  txHash: `0x${string}`;
  logIndex: number;
}

interface LiveData {
  walls: number[][];
  leaders: number[];
  season: LiveSeason | null;
  pools: Record<number, number>;
  templates: TemplateDef[];
  crews: LiveCrew[];
  events: LiveEvent[];
  blockNumber: bigint;
  updatedAt: number;
}

interface AccountData {
  address: Address;
  crewId: number;
  paint: number;
  usdg: number;
  lastFaucetAt: number;
  allowanceShop: bigint;
  allowanceTemplates: bigint;
  allowanceSeasons: bigint;
  claimableRoyalty: number;
}

interface TxNote {
  kind: "ok" | "err";
  text: string;
  hash?: string;
}

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
}

function getProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { ethereum?: Eip1193Provider }).ethereum ?? null;
}

function crewColor(crewId: number): string {
  const colors = ["#ffd400", "#ff3b30", "#34c759", "#38a3ff", "#ff2d55", "#ff8a00", "#00c7be", "#af52de"];
  if (crewId <= 0) return "#ffd400";
  return colors[(crewId - 1) % colors.length];
}

async function ensureLiveChain(provider: Eip1193Provider): Promise<void> {
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: LIVE_CHAIN_ID_HEX }] });
  } catch (error) {
    const code = (error as { code?: number })?.code;
    if (code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: LIVE_CHAIN_ID_HEX,
            chainName: "Arbitrum Sepolia",
            nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: [LIVE_RPC_URL],
            blockExplorerUrls: [LIVE_EXPLORER],
          },
        ],
      });
    } else {
      throw error;
    }
  }
}

async function fetchLiveData(): Promise<LiveData> {
  const pc = livePublicClient;
  const [wordsList, leadersRaw, seasonIdRaw, templateStructs, crewLogs, strokeLogs, blockNumber] = await Promise.all([
    Promise.all(
      Array.from({ length: WALL_COUNT }, (_, i) =>
        pc.readContract({ address: A.wallEngine, abi: wallEngineAbi, functionName: "wallWords", args: [BigInt(i)] }),
      ),
    ),
    Promise.all(
      Array.from({ length: WALL_COUNT }, (_, i) =>
        pc.readContract({ address: A.wallEngine, abi: wallEngineAbi, functionName: "topCrew", args: [BigInt(i)] }),
      ),
    ),
    pc.readContract({ address: A.seasonManager, abi: seasonManagerAbi, functionName: "currentSeasonId" }),
    Promise.all(
      TEMPLATE_IDS.map((id) =>
        pc.readContract({
          address: A.templateRegistry,
          abi: templateRegistryAbi,
          functionName: "getTemplate",
          args: [BigInt(id)],
        }),
      ),
    ),
    pc.getContractEvents({
      address: A.crewRegistry,
      abi: crewRegistryAbi,
      eventName: "CrewCreated",
      fromBlock: LIVE_DEPLOY_BLOCK,
      toBlock: "latest",
    }),
    pc.getContractEvents({
      address: A.pixoGame,
      abi: pixoGameAbi,
      eventName: "StrokePainted",
      fromBlock: LIVE_DEPLOY_BLOCK,
      toBlock: "latest",
    }),
    pc.getBlockNumber(),
  ]);

  const walls = wordsList.map((words) => decodeWallWords(words as readonly bigint[]));
  const leaders = leadersRaw.map((v) => Number(v));

  const templates: TemplateDef[] = [];
  TEMPLATE_IDS.forEach((id, index) => {
    const raw = templateStructs[index];
    if (!raw) return;
    const t = raw as {
      width: number | bigint;
      height: number | bigint;
      data: `0x${string}`;
      royaltyPerUse: bigint;
      uses: bigint | number;
    };
    const def = toTemplateDef(id, t);
    if (def) templates.push(def);
  });

  const crewMap = new Map<number, LiveCrew>();
  for (const log of crewLogs) {
    const args = log.args as { crewId?: number | bigint; name?: string; captain?: string } | undefined;
    if (!args || args.crewId === undefined) continue;
    const id = Number(args.crewId);
    crewMap.set(id, { id, name: args.name ?? `Crew #${id}`, captain: args.captain ?? "", active: true });
  }
  const crews = [...crewMap.values()].sort((a, b) => a.id - b.id);

  const seasonId = Number(seasonIdRaw);
  let season: LiveSeason | null = null;
  const pools: Record<number, number> = {};
  if (seasonId > 0) {
    const [startAt, endAt, settled] = await pc.readContract({
      address: A.seasonManager,
      abi: seasonManagerAbi,
      functionName: "seasons",
      args: [BigInt(seasonId)],
    });
    const now = Math.floor(Date.now() / 1000);
    season = {
      id: seasonId,
      startAt: Number(startAt),
      endAt: Number(endAt),
      settled: Boolean(settled),
      active: !settled && now >= Number(startAt) && now < Number(endAt),
    };
    const poolValues = await Promise.all(
      Array.from({ length: WALL_COUNT }, (_, wallId) =>
        pc.readContract({
          address: A.seasonManager,
          abi: seasonManagerAbi,
          functionName: "pools",
          args: [BigInt(seasonId), BigInt(wallId)],
        }),
      ),
    );
    poolValues.forEach((value, wallId) => {
      pools[wallId] = Number(value) / 1e6;
    });
  }

  const events: LiveEvent[] = strokeLogs
    .map((log): LiveEvent | null => {
      const args = log.args as
        | {
            painter?: string;
            crewId?: number | bigint;
            wallId?: number | bigint;
            templateId?: bigint;
            x?: number | bigint;
            y?: number | bigint;
            cost?: bigint;
            empty?: number | bigint;
            own?: number | bigint;
            enemy?: number | bigint;
          }
        | undefined;
      if (!args) return null;
      return {
        id: `${log.transactionHash ?? "0x"}:${log.logIndex ?? 0}`,
        painter: args.painter ?? "",
        crewId: Number(args.crewId ?? 0),
        wallId: Number(args.wallId ?? 0),
        templateId: Number(args.templateId ?? 0),
        x: Number(args.x ?? 0),
        y: Number(args.y ?? 0),
        cost: Number(args.cost ?? 0),
        cells: Number(args.empty ?? 0) + Number(args.own ?? 0) + Number(args.enemy ?? 0),
        blockNumber: log.blockNumber ?? 0n,
        txHash: log.transactionHash ?? "0x",
        logIndex: log.logIndex ?? 0,
      };
    })
    .filter((e): e is LiveEvent => e !== null)
    .sort((a, b) => {
      if (a.blockNumber !== b.blockNumber) return a.blockNumber > b.blockNumber ? -1 : 1;
      return b.logIndex - a.logIndex;
    });

  return {
    walls,
    leaders,
    season,
    pools,
    templates: templates.length > 0 ? templates : TEMPLATES,
    crews,
    events,
    blockNumber,
    updatedAt: Date.now(),
  };
}

async function fetchAccount(address: Address): Promise<AccountData> {
  const pc = livePublicClient;
  const [crewId, paint, usdg, lastFaucetAt, allowanceShop, allowanceTemplates, allowanceSeasons, claimableRoyalty] =
    await Promise.all([
      pc.readContract({ address: A.crewRegistry, abi: crewRegistryAbi, functionName: "crewOf", args: [address] }),
      pc.readContract({ address: A.paintShop, abi: paintShopAbi, functionName: "paintBalance", args: [address] }),
      pc.readContract({ address: A.usdg, abi: usdgAbi, functionName: "balanceOf", args: [address] }),
      pc.readContract({ address: A.paintShop, abi: paintShopAbi, functionName: "lastFaucetAt", args: [address] }),
      pc.readContract({ address: A.usdg, abi: usdgAbi, functionName: "allowance", args: [address, A.paintShop] }),
      pc.readContract({ address: A.usdg, abi: usdgAbi, functionName: "allowance", args: [address, A.templateRegistry] }),
      pc.readContract({ address: A.usdg, abi: usdgAbi, functionName: "allowance", args: [address, A.seasonManager] }),
      pc.readContract({
        address: A.templateRegistry,
        abi: templateRegistryAbi,
        functionName: "claimableRoyalties",
        args: [address],
      }),
    ]);
  return {
    address,
    crewId: Number(crewId),
    paint: Number(paint),
    usdg: Number(usdg) / 1e6,
    lastFaucetAt: Number(lastFaucetAt),
    allowanceShop: allowanceShop as bigint,
    allowanceTemplates: allowanceTemplates as bigint,
    allowanceSeasons: allowanceSeasons as bigint,
    claimableRoyalty: Number(claimableRoyalty) / 1e6,
  };
}

export default function LivePage() {
  const [live, setLive] = useState<LiveData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [account, setAccount] = useState<Address | null>(null);
  const [hasProvider, setHasProvider] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [acct, setAcct] = useState<AccountData | null>(null);

  const [wallId, setWallId] = useState(0);
  const [templateId, setTemplateId] = useState(1);
  const [anchor, setAnchor] = useState({ x: 13, y: 13 });
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [txBusy, setTxBusy] = useState<string | null>(null);
  const [txNote, setTxNote] = useState<TxNote | null>(null);
  const [crewName, setCrewName] = useState("");
  const [sponsorAmount, setSponsorAmount] = useState("1");
  const [nowSec, setNowSec] = useState(0);

  const accountRef = useRef<Address | null>(null);
  accountRef.current = account;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await fetchLiveData();
      setLive(data);
      setLoadError(null);
      const addr = accountRef.current;
      if (addr) {
        try {
          setAcct(await fetchAccount(addr));
        } catch {
          // account reads are best-effort; the chain snapshot above stays visible
        }
      }
    } catch (error) {
      setLoadError(readableTxError(error));
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Initial load + 12s polling + 1s clock.
  useEffect(() => {
    setHasProvider(Boolean(getProvider()));
    setNowSec(Math.floor(Date.now() / 1000));
    void refresh();
    const poll = window.setInterval(() => void refresh(), 12_000);
    const clock = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [refresh]);

  // Silent reconnect if the wallet already authorised this site.
  useEffect(() => {
    const provider = getProvider();
    if (!provider) return;
    let cancelled = false;
    (async () => {
      try {
        const accounts = (await provider.request({ method: "eth_accounts" })) as string[];
        if (!cancelled && accounts.length > 0) {
          const addr = accounts[0] as Address;
          setAccount(addr);
          try {
            setAcct(await fetchAccount(addr));
          } catch {
            // ignore; user can click connect
          }
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const connect = async () => {
    const provider = getProvider();
    if (!provider) {
      setTxNote({
        kind: "err",
        text: "No EVM wallet detected in this browser. Install MetaMask or Rabby, or open this page in a wallet-enabled browser.",
      });
      return;
    }
    setConnecting(true);
    setTxNote(null);
    try {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      if (!accounts?.length) throw new Error("No account returned by wallet.");
      const addr = accounts[0] as Address;
      await ensureLiveChain(provider);
      setAccount(addr);
      setAcct(await fetchAccount(addr));
      setTxNote({ kind: "ok", text: `Connected ${shortAddr(addr)} on Arbitrum Sepolia.` });
    } catch (error) {
      setTxNote({ kind: "err", text: readableTxError(error) });
    } finally {
      setConnecting(false);
    }
  };

  const sendTx = async (label: string, action: (wallet: WalletClient) => Promise<Hash>) => {
    const provider = getProvider();
    const addr = account;
    if (!provider || !addr) {
      setTxNote({ kind: "err", text: "Connect your wallet first (top right)." });
      return;
    }
    setTxBusy(label);
    setTxNote(null);
    try {
      await ensureLiveChain(provider);
      const wallet = createWalletClient({ chain: livePublicClient.chain, transport: custom(provider), account: addr });
      const hash = await action(wallet);
      setTxNote({ kind: "ok", text: `${label} sent — waiting for confirmation…`, hash });
      const receipt = await livePublicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Transaction reverted on-chain.");
      setTxNote({ kind: "ok", text: `${label} confirmed in block ${receipt.blockNumber}.`, hash });
      await refresh();
    } catch (error) {
      setTxNote({ kind: "err", text: `${label}: ${readableTxError(error)}` });
    } finally {
      setTxBusy(null);
    }
  };

  const templates = live?.templates ?? TEMPLATES;
  const template = templates.find((t) => t.id === templateId) ?? templates[0] ?? TEMPLATES[0];
  const district = DISTRICTS[wallId];
  const wall = live?.walls[wallId];
  const pos = clampAnchor(template, anchor.x, anchor.y);
  const myCrewId = acct?.crewId ?? 0;
  const myCrew = live?.crews.find((c) => c.id === myCrewId);
  const quote = wall ? quotePlacement(wall, template, pos.x, pos.y, myCrewId) : null;
  const shares = wall ? controlShares(wall) : [];
  const leaderId = live?.leaders[wallId] ?? 0;
  const leaderCrew = live?.crews.find((c) => c.id === leaderId);
  const pool = live?.pools[wallId] ?? 0;
  const countdown = live?.season ? formatCountdown(live.season.endAt * 1000 - nowSec * 1000) : "—";
  const seasonOver = live?.season ? !live.season.active : true;

  const ghost = useMemo(() => {
    if (!wall) return null;
    return { template, x: pos.x, y: pos.y, crewId: myCrewId || 1, crewColor: crewColor(myCrewId || 1) };
  }, [wall, template, pos.x, pos.y, myCrewId]);

  const selectTemplate = (id: number) => {
    const next = templates.find((t) => t.id === id) ?? TEMPLATE_BY_ID[id];
    if (!next) return;
    setTemplateId(id);
    setAnchor(clampAnchor(next, pos.x, pos.y));
  };

  const nudge = (dx: number, dy: number) => setAnchor(clampAnchor(template, pos.x + dx, pos.y + dy));

  const handleWallClick = (cell: { x: number; y: number }) => {
    setAnchor(
      clampAnchor(
        template,
        cell.x - Math.floor((template.width - 1) / 2),
        cell.y - Math.floor((template.height - 1) / 2),
      ),
    );
  };

  const onClaimFaucet = () =>
    sendTx("Claim daily paint", (wallet) =>
      wallet.writeContract({
        address: A.paintShop,
        abi: paintShopAbi,
        functionName: "claimDailyPaint",
        account: account!,
        chain: livePublicClient.chain,
      }),
    );

  const onMintUsdg = () =>
    sendTx("Mint 5 test USDG", (wallet) =>
      wallet.writeContract({
        address: A.usdg,
        abi: usdgAbi,
        functionName: "mint",
        args: [account!, 5_000_000n],
        account: account!,
        chain: livePublicClient.chain,
      }),
    );

  const onBuyPaint = () =>
    sendTx("Buy 1 USDG of paint", async (wallet) => {
      if (!acct) throw new Error("Account data still loading.");
      if (acct.allowanceShop < 1_000_000n) {
        const approveHash = await wallet.writeContract({
          address: A.usdg,
          abi: usdgAbi,
          functionName: "approve",
          args: [A.paintShop, MAX_APPROVAL],
          account: account!,
          chain: livePublicClient.chain,
        });
        await livePublicClient.waitForTransactionReceipt({ hash: approveHash });
      }
      return wallet.writeContract({
        address: A.paintShop,
        abi: paintShopAbi,
        functionName: "buyPaint",
        args: [1_000_000n],
        account: account!,
        chain: livePublicClient.chain,
      });
    });

  const onCreateCrew = () => {
    const name = crewName.trim();
    void sendTx(`Create crew “${name}”`, (wallet) =>
      wallet.writeContract({
        address: A.crewRegistry,
        abi: crewRegistryAbi,
        functionName: "createCrew",
        args: [name],
        account: account!,
        chain: livePublicClient.chain,
      }),
    );
  };

  const onJoinCrew = (id: number, name: string) =>
    sendTx(`Join ${name}`, (wallet) =>
      wallet.writeContract({
        address: A.crewRegistry,
        abi: crewRegistryAbi,
        functionName: "joinCrew",
        args: [id],
        account: account!,
        chain: livePublicClient.chain,
      }),
    );

  const onSpray = () => {
    if (!acct || !quote) {
      setTxNote({ kind: "err", text: "Connect your wallet and join a crew first." });
      return;
    }
    if (seasonOver) {
      setTxNote({ kind: "err", text: "Season 1 has ended; ask the owner to start the next season." });
      return;
    }
    if (acct.paint < quote.cost) {
      setTxNote({ kind: "err", text: `Not enough paint: need ${quote.cost}, you have ${acct.paint}. Claim the daily faucet or buy paint.` });
      return;
    }
    const royaltyBase = BigInt(Math.round(template.royalty * 1e6));
    if (acct.usdg * 1e6 + 0.5 < template.royalty * 1e6) {
      setTxNote({ kind: "err", text: "Not enough USDG for this stencil's royalty. Mint test USDG first." });
      return;
    }
    void sendTx(`Spray ${template.name} on ${district.name}`, async (wallet) => {
      if (royaltyBase > 0n && acct.allowanceTemplates < royaltyBase) {
        const approveHash = await wallet.writeContract({
          address: A.usdg,
          abi: usdgAbi,
          functionName: "approve",
          args: [A.templateRegistry, MAX_APPROVAL],
          account: account!,
          chain: livePublicClient.chain,
        });
        await livePublicClient.waitForTransactionReceipt({ hash: approveHash });
      }
      return wallet.writeContract({
        address: A.pixoGame,
        abi: pixoGameAbi,
        functionName: "paint",
        args: [wallId, BigInt(template.id), pos.x, pos.y],
        account: account!,
        chain: livePublicClient.chain,
      });
    });
  };

  const onSponsor = () => {
    const amount = Number(sponsorAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setTxNote({ kind: "err", text: "Enter a positive USDG amount." });
      return;
    }
    if (!acct || acct.usdg + 1e-9 < amount) {
      setTxNote({ kind: "err", text: "Not enough USDG. Mint 5 test USDG first." });
      return;
    }
    const amountBase = BigInt(Math.round(amount * 1e6));
    void sendTx(`Sponsor ${district.name} with ${formatUsdg(amount)}`, async (wallet) => {
      if (acct.allowanceSeasons < amountBase) {
        const approveHash = await wallet.writeContract({
          address: A.usdg,
          abi: usdgAbi,
          functionName: "approve",
          args: [A.seasonManager, MAX_APPROVAL],
          account: account!,
          chain: livePublicClient.chain,
        });
        await livePublicClient.waitForTransactionReceipt({ hash: approveHash });
      }
      return wallet.writeContract({
        address: A.seasonManager,
        abi: seasonManagerAbi,
        functionName: "sponsorPool",
        args: [BigInt(wallId), amountBase],
        account: account!,
        chain: livePublicClient.chain,
      });
    });
  };

  const busy = txBusy !== null;

  return (
    <div className="wrap play-page live-page">
      <div className="page-head">
        <div>
          <p className="section-kicker">Live · Arbitrum Sepolia · chain 421614</p>
          <h1>The wall, on-chain.</h1>
          <p className="page-lede">
            Real contracts, real transactions. Connect any EVM wallet on Arbitrum Sepolia, mint test USDG, join a
            crew and spray on the live wall. Every wall is read straight from the chain.
          </p>
        </div>
        <div className="page-head-side">
          <span className="live-pill">
            <span className="pulse" aria-hidden="true" />
            {live ? `Block ${formatNumber(Number(live.blockNumber))}` : "Loading chain…"}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          {account ? (
            <span className="live-account">
              <span className="crew-dot" style={{ backgroundColor: crewColor(myCrewId) }} />
              {shortAddr(account)}
            </span>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void connect()} disabled={connecting}>
              {connecting ? "Connecting…" : hasProvider ? "Connect wallet" : "Wallet not detected"}
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <p className="feedback feedback-err feedback-banner" role="alert">
          Chain read failed: {loadError}{" "}
          <button type="button" className="inline-link" onClick={() => void refresh()}>
            Retry
          </button>
        </p>
      )}

      {txNote && (
        <p className={`feedback feedback-banner ${txNote.kind === "ok" ? "feedback-ok" : "feedback-err"}`} role="status">
          {txNote.text}
          {txNote.hash && (
            <>
              {" "}
              <a className="inline-link" href={explorerTx(txNote.hash)} target="_blank" rel="noreferrer">
                View tx ↗
              </a>
            </>
          )}
        </p>
      )}

      <div className="play-layout live-grid">
        <section className="play-main" aria-label="Live district wall">
          <div className="district-tabs" role="tablist" aria-label="Districts">
            {DISTRICTS.map((d) => {
              const lead = live?.crews.find((c) => c.id === live.leaders[d.id]);
              return (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={wallId === d.id}
                  className={`district-tab ${wallId === d.id ? "is-active" : ""}`}
                  onClick={() => setWallId(d.id)}
                >
                  <span className="district-tab-name">
                    {lead && <span className="crew-dot" style={{ backgroundColor: crewColor(lead.id) }} />}
                    {d.name}
                  </span>
                  <span className="district-tab-zone">{d.zone}</span>
                </button>
              );
            })}
          </div>

          <div className="wall-card">
            <div className="wall-top">
              <div className="wall-title-block">
                <span className="mini-tag">
                  District {String(wallId + 1).padStart(2, "0")} · {district.zone}
                </span>
                <h2>
                  {district.name} <span>{district.tagline}</span>
                </h2>
              </div>
              <div className="wall-top-right">
                {leaderCrew ? (
                  <span className="leader-chip">
                    <span className="crew-dot" style={{ backgroundColor: crewColor(leaderCrew.id) }} />
                    <span>
                      <strong>{leaderCrew.name}</strong> leads ·{" "}
                      {(() => {
                        const cells = shares[0]?.cells ?? 0;
                        const pct = (cells / 1024) * 100;
                        return cells > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`;
                      })()}
                    </span>
                  </span>
                ) : (
                  <span className="leader-chip">{live ? "Blank wall" : "Reading chain…"}</span>
                )}
                <span className="mono wall-coords">
                  {hover ? `cursor ${String(hover.x).padStart(2, "0")},${String(hover.y).padStart(2, "0")}` : "tap wall to position"}
                </span>
              </div>
            </div>

            <div className="wall-frame">
              {wall ? (
                <WallCanvas
                  wall={wall}
                  ghost={ghost}
                  onHoverCell={setHover}
                  onClickCell={handleWallClick}
                  label={`${district.name} live wall on Arbitrum Sepolia`}
                />
              ) : (
                <div className="live-canvas-placeholder">Loading wall from Arbitrum Sepolia…</div>
              )}
            </div>

            <div className="strip-head">
              <div>
                <span className="mini-tag">On-chain stencils · 10 official</span>
                <h3>Pick your tag</h3>
              </div>
              <span className="mono strip-hint">Click the wall to move · then hit Spray on-chain</span>
            </div>
            <div className="template-strip" role="listbox" aria-label="Stencil templates">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={template.id === t.id}
                  className={`tpl-btn ${template.id === t.id ? "is-active" : ""}`}
                  onClick={() => selectTemplate(t.id)}
                >
                  <TemplateGlyph template={t} size={58} />
                  <span className="tpl-name">{t.name}</span>
                  <span className="tpl-meta mono">
                    {t.width}×{t.height} · {t.royalty > 0 ? `${t.royalty} USDG` : "free"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <aside className="play-side" aria-label="Live wallet and actions">
          <div className="spray-panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Spray ticket · live</span>
                <h3>{template.name}</h3>
              </div>
              {account ? (
                <span className="crew-chip crew-chip-sm">
                  <span className="crew-dot" style={{ backgroundColor: crewColor(myCrewId) }} />
                  {myCrew ? myCrew.name : "No crew yet"}
                </span>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void connect()} disabled={connecting}>
                  Connect
                </button>
              )}
            </div>

            <div className="spray-preview">
              <div className="glyph-box">
                <TemplateGlyph template={template} size={72} />
              </div>
              <div className="spray-preview-copy">
                <p>{template.blurb}</p>
                <span className="mono">
                  {template.width}×{template.height} cells · anchor {pos.x},{pos.y}
                </span>
              </div>
            </div>

            <div className="nudge-row">
              <span className="mini-tag">Position</span>
              <div className="nudge-buttons">
                <button type="button" className="nudge-btn" onClick={() => nudge(-1, 0)} aria-label="Move stencil left">
                  ←
                </button>
                <button type="button" className="nudge-btn" onClick={() => nudge(0, -1)} aria-label="Move stencil up">
                  ↑
                </button>
                <button type="button" className="nudge-btn" onClick={() => nudge(0, 1)} aria-label="Move stencil down">
                  ↓
                </button>
                <button type="button" className="nudge-btn" onClick={() => nudge(1, 0)} aria-label="Move stencil right">
                  →
                </button>
                <button
                  type="button"
                  className="nudge-btn nudge-btn-wide"
                  onClick={() => setAnchor({ x: Math.floor((32 - template.width) / 2), y: Math.floor((32 - template.height) / 2) })}
                >
                  Centre
                </button>
              </div>
            </div>

            <dl className="quote-list">
              <div>
                <dt>Blank cells × 1</dt>
                <dd className="mono">{quote ? quote.empty : "—"}</dd>
              </div>
              <div>
                <dt>Your crew&apos;s cells × 1</dt>
                <dd className="mono">{quote ? quote.own : "—"}</dd>
              </div>
              <div>
                <dt>Rival cells × 2</dt>
                <dd className="mono">{quote ? quote.enemy : "—"}</dd>
              </div>
              <div className="quote-total">
                <dt>Paint total</dt>
                <dd className="mono">{quote ? quote.cost : "—"}</dd>
              </div>
              <div>
                <dt>Stencil royalty (USDG)</dt>
                <dd className="mono">{template.royalty > 0 ? template.royalty.toFixed(2) : "Free"}</dd>
              </div>
            </dl>

            <button
              type="button"
              className="btn btn-primary btn-block spray-btn"
              onClick={onSpray}
              disabled={busy || !account || !live || seasonOver}
            >
              {txBusy
                ? txBusy
                : !account
                  ? "Connect wallet to spray"
                  : seasonOver
                    ? "Season ended"
                    : `Spray ${template.name} on-chain`}
              <span aria-hidden="true">✦</span>
            </button>

            {account && (
              <div className="balance-row">
                <div>
                  <span className="mini-tag">Paint</span>
                  <strong className="mono">{acct ? formatNumber(acct.paint) : "…"}</strong>
                </div>
                <div>
                  <span className="mini-tag">USDG</span>
                  <strong className="mono">{acct ? acct.usdg.toFixed(2) : "…"}</strong>
                </div>
                <div>
                  <span className="mini-tag">Crew id</span>
                  <strong className="mono">{acct ? (acct.crewId === 0 ? "none" : `#${acct.crewId}`) : "…"}</strong>
                </div>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Live season</span>
                <h3>{live?.season ? `Season ${live.season.id}` : "No season"}</h3>
              </div>
              <span className="pool-chip mono">{live?.season?.active ? countdown : live?.season?.settled ? "Settled" : "Inactive"}</span>
            </div>
            <p className="panel-note">
              {district.name} prize pool: <strong className="mono">{formatUsdg(pool)}</strong> in MockUSDG. At season
              end, the leading crew&apos;s members claim pro-rata by contribution.
            </p>
            {seasonsSponsor(account, acct, sponsorAmount, setSponsorAmount, onSponsor, busy)}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Wallet actions</span>
                <h3>{account ? shortAddr(account) : "Connect a wallet"}</h3>
              </div>
              <Link prefetch={false} href="/rewards" className="inline-link">
                Demo wallet →
              </Link>
            </div>
            {!account ? (
              <p className="panel-note">
                {hasProvider
                  ? "Connect an EVM wallet to claim paint, mint test USDG and spray on-chain."
                  : "No EVM wallet detected in this browser. Install MetaMask or Rabby (or open in a wallet browser) to send transactions; the live wall above stays readable without one."}
              </p>
            ) : acct && acct.crewId === 0 ? (
              <div className="live-crew-box">
                <p className="panel-note">Join an existing crew or create a new one before spraying.</p>
                {live && live.crews.length > 0 && (
                  <div className="live-crew-list">
                    {live.crews.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => void onJoinCrew(c.id, c.name)}
                      >
                        Join #{c.id} {c.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="live-inline-form">
                  <input
                    className="text-input"
                    value={crewName}
                    onChange={(e) => setCrewName(e.target.value)}
                    placeholder="New crew name (2–32 chars)"
                    maxLength={32}
                    aria-label="New crew name"
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || crewName.trim().length < 2}
                    onClick={onCreateCrew}
                  >
                    Create
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="live-actions-grid">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void onClaimFaucet()}>
                    Claim 100 paint
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void onMintUsdg()}>
                    Mint 5 test USDG
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void onBuyPaint()}>
                    Buy 1,000 paint (1 USDG)
                  </button>
                  {acct && acct.claimableRoyalty > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void sendTx("Claim creator royalties", (wallet) =>
                          wallet.writeContract({
                            address: A.templateRegistry,
                            abi: templateRegistryAbi,
                            functionName: "claimRoyalty",
                            account: account!,
                            chain: livePublicClient.chain,
                          }),
                        )
                      }
                    >
                      Claim {formatUsdg(acct.claimableRoyalty)} royalties
                    </button>
                  )}
                </div>
                <p className="panel-note small-note">
                  Paint faucet: 100 credits / 24h. MockUSDG is a free test token (6 decimals) minted by anyone on
                  Sepolia. Real USDG replaces it on Arbitrum One.
                </p>
              </>
            )}
          </div>

          <div className="panel feed-panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Live feed · on-chain events</span>
                <h3>Fresh paint</h3>
              </div>
              <span className="mono feed-count">{live?.events.length ?? 0} strokes</span>
            </div>
            <ul className="feed-list">
              {live && live.events.length === 0 && <li className="empty-note">No strokes yet on this deployment.</li>}
              {(live?.events ?? []).slice(0, 12).map((ev) => {
                const crew = live?.crews.find((c) => c.id === ev.crewId);
                const tpl = templates.find((t) => t.id === ev.templateId) ?? TEMPLATE_BY_ID[ev.templateId];
                const dist = DISTRICTS[ev.wallId];
                return (
                  <li key={ev.id} className="feed-item">
                    <span className="crew-dot" style={{ backgroundColor: crewColor(ev.crewId) }} />
                    <div className="feed-main">
                      <p>
                        <strong>{crew?.name ?? `Crew #${ev.crewId}`}</strong> sprayed{" "}
                        <strong>{tpl?.name ?? `Stencil #${ev.templateId}`}</strong> on {dist?.name ?? `Wall ${ev.wallId}`}
                      </p>
                      <span className="mono feed-meta">
                        +{ev.cells} cells · {ev.cost} paint · block {formatNumber(Number(ev.blockNumber))} ·{" "}
                        <a className="inline-link" href={explorerTx(ev.txHash)} target="_blank" rel="noreferrer">
                          tx ↗
                        </a>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="panel">
            <span className="mini-tag">Live deployment · Sourcify verified</span>
            <h3>Arbitrum Sepolia contracts</h3>
            <ul className="live-contract-list mono">
              <li>
                PixoGame <a href={`${LIVE_EXPLORER}/address/${A.pixoGame}`} target="_blank" rel="noreferrer">{shortAddr(A.pixoGame)} ↗</a>
              </li>
              <li>
                WallEngineSolidity <a href={`${LIVE_EXPLORER}/address/${A.wallEngine}`} target="_blank" rel="noreferrer">{shortAddr(A.wallEngine)} ↗</a>
              </li>
              <li>
                PaintShop <a href={`${LIVE_EXPLORER}/address/${A.paintShop}`} target="_blank" rel="noreferrer">{shortAddr(A.paintShop)} ↗</a>
              </li>
              <li>
                TemplateRegistry <a href={`${LIVE_EXPLORER}/address/${A.templateRegistry}`} target="_blank" rel="noreferrer">{shortAddr(A.templateRegistry)} ↗</a>
              </li>
              <li>
                SeasonManager <a href={`${LIVE_EXPLORER}/address/${A.seasonManager}`} target="_blank" rel="noreferrer">{shortAddr(A.seasonManager)} ↗</a>
              </li>
              <li>
                CrewRegistry <a href={`${LIVE_EXPLORER}/address/${A.crewRegistry}`} target="_blank" rel="noreferrer">{shortAddr(A.crewRegistry)} ↗</a>
              </li>
              <li>
                MockUSDG <a href={`${LIVE_EXPLORER}/address/${A.usdg}`} target="_blank" rel="noreferrer">{shortAddr(A.usdg)} ↗</a>
              </li>
            </ul>
            <p className="panel-note small-note">
              Stylus activations are paused on Arbitrum chains since 2026-10-02, so this testnet uses
              WallEngineSolidity, a 1:1 fallback with the same ABI and rules as the Rust engine. Need Sepolia ETH for
              gas? Use an{" "}
              <a className="inline-link" href="https://openfaucet.org/arbitrum-sepolia" target="_blank" rel="noreferrer">
                Arbitrum Sepolia faucet ↗
              </a>
              . Season ends {live?.season ? new Date(live.season.endAt * 1000).toLocaleString() : "—"}.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function seasonsSponsor(
  account: Address | null,
  acct: AccountData | null,
  sponsorAmount: string,
  setSponsorAmount: (v: string) => void,
  onSponsor: () => void,
  busy: boolean,
) {
  return (
    <div className="sponsor-form">
      <label className="field-label" htmlFor="live-sponsor-amount">
        Sponsor this district (USDG)
      </label>
      <div className="sponsor-amount-row">
        <input
          id="live-sponsor-amount"
          className="text-input"
          inputMode="decimal"
          value={sponsorAmount}
          onChange={(e) => setSponsorAmount(e.target.value)}
          placeholder="1"
        />
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !account || !acct} onClick={onSponsor}>
          Sponsor
        </button>
      </div>
    </div>
  );
}
