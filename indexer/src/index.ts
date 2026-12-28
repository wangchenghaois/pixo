/**
 * PIXO indexer — lightweight viem-based event + state indexer.
 *
 * - Polls PixoGame / CrewRegistry / TemplateRegistry / SeasonManager events in block chunks.
 * - Rebuilds the 8 walls directly from the Stylus WallEngine (`wallWords`), decoded into the same
 *   cell encoding as the frontend: cell = ownerCrewId * 16 + colourIndex (0 = empty).
 * - Serves JSON over HTTP: /health, /state, /walls, /events.
 *
 * Configure via environment variables (see .env.example). Runs fine with zero contracts configured
 * (serves an empty state), which keeps local development simple.
 */
import { createServer } from "node:http";
import { formatUnits, getAddress, http, createPublicClient, type Address } from "viem";
import { arbitrum, arbitrumSepolia } from "viem/chains";

import {
  WALL_CELLS,
  WALL_COUNT,
  crewRegistryAbi,
  pixoGameAbi,
  seasonManagerAbi,
  templateRegistryAbi,
  wallEngineAbi,
} from "./abi.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 421614);
const RPC_URL = process.env.RPC_URL ?? (CHAIN_ID === 42161 ? "https://arb1.arbitrum.io/rpc" : "https://sepolia-rollup.arbitrum.io/rpc");
const PORT = Number(process.env.PORT ?? 8787);
const POLL_MS = Number(process.env.POLL_MS ?? 5000);
const START_BLOCK = process.env.START_BLOCK ? BigInt(process.env.START_BLOCK) : null;
const BACKFILL_BLOCKS = BigInt(process.env.BACKFILL_BLOCKS ?? "50000");
const CHUNK_SIZE = BigInt(process.env.LOG_CHUNK_SIZE ?? "10000");
const MAX_EVENTS = 500;

function envAddress(name: string): Address | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  try {
    return getAddress(raw) as Address;
  } catch {
    console.warn(`[pixo-indexer] ignoring invalid address in ${name}: ${raw}`);
    return null;
  }
}

const contracts = {
  game: envAddress("PIXO_GAME_ADDRESS"),
  crews: envAddress("CREW_REGISTRY_ADDRESS"),
  templates: envAddress("TEMPLATE_REGISTRY_ADDRESS"),
  seasons: envAddress("SEASON_MANAGER_ADDRESS"),
  wallEngine: envAddress("WALL_ENGINE_ADDRESS"),
};

const chain = CHAIN_ID === 42161 ? arbitrum : arbitrumSepolia;
const client = createPublicClient({
  chain,
  transport: http(RPC_URL, { timeout: 20_000, retryCount: 2 }),
});

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type ContractName = "PixoGame" | "CrewRegistry" | "TemplateRegistry" | "SeasonManager";

interface IndexedEvent {
  id: string;
  contract: ContractName;
  eventName: string;
  blockNumber: string;
  txHash: string;
  logIndex: number;
  args: Record<string, Json>;
  indexedAt: number;
}

interface CrewRecord {
  id: number;
  name: string;
  captain: string;
  active: boolean;
}

interface TemplateRecord {
  id: number;
  creator: string;
  width: number;
  height: number;
  royaltyPerUse: string;
  royaltyUsdg: string;
  builtin: boolean;
  uses: number;
}

interface SeasonRecord {
  id: number;
  startAt: number;
  endAt: number;
  settled: boolean;
  active: boolean;
  secondsLeft: number;
}

interface RawEventLog {
  eventName?: string;
  args?: unknown;
  blockNumber?: bigint | null;
  transactionHash?: string | null;
  logIndex?: number | null;
}

const state = {
  chainId: CHAIN_ID,
  startedAt: Date.now(),
  updatedAt: 0,
  lastBlock: null as string | null,
  rpcOk: false,
  lastError: null as string | null,
  events: [] as IndexedEvent[],
  seenEventIds: new Set<string>(),
  crews: {} as Record<string, CrewRecord>,
  templates: {} as Record<string, TemplateRecord>,
  season: null as SeasonRecord | null,
  pools: {} as Record<string, { baseUnits: string; usdg: string }>,
  champions: {} as Record<string, number | null>,
  walls: [] as number[][],
  wallLeaders: {} as Record<string, number>,
  wallsPainted: [] as number[],
};

let nextBlock: bigint | null = START_BLOCK;
let initialized = false;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function jsonSafe(value: unknown): Json {
  if (typeof value === "bigint") return value.toString();
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (typeof value === "object") {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = jsonSafe(v);
    return out;
  }
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  return fallback;
}

function asString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "bigint" || typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function formatUsdg(baseUnits: bigint): string {
  return formatUnits(baseUnits, 6);
}

/** Decode 64 packed words into 1024 cell codes: crewId * 16 + colourIndex. */
function decodeWall(words: readonly bigint[]): number[] {
  const cells: number[] = [];
  for (let row = 0; row < 32; row++) {
    for (let half = 0; half < 2; half++) {
      const word = words[row * 2 + half] ?? 0n;
      for (let i = 0; i < 16; i++) {
        const cell = (word >> BigInt(i * 16)) & 0xffffn;
        cells.push(Number(cell));
      }
    }
  }
  if (cells.length !== WALL_CELLS) throw new Error(`decoded wall has ${cells.length} cells`);
  return cells;
}

function deriveLeader(wall: number[]): number {
  const counts = new Map<number, number>();
  for (const cell of wall) {
    if (cell === 0) continue;
    const owner = Math.floor(cell / 16);
    if (owner === 0) continue;
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  let bestId = 0;
  let bestCount = 0;
  for (const [id, count] of counts) {
    if (count > bestCount || (count === bestCount && (bestId === 0 || id < bestId))) {
      bestId = id;
      bestCount = count;
    }
  }
  return bestId;
}

function trimEvents() {
  if (state.events.length > MAX_EVENTS) state.events.length = MAX_EVENTS;
  state.events.sort((a, b) => {
    const bn = BigInt(b.blockNumber) - BigInt(a.blockNumber);
    if (bn !== 0n) return bn > 0n ? 1 : -1;
    return b.logIndex - a.logIndex;
  });
}

// ---------------------------------------------------------------------------
// Event ingestion
// ---------------------------------------------------------------------------

function ingest(contract: ContractName, logs: readonly RawEventLog[]): void {
  for (const log of logs) {
    const eventName = log.eventName ?? "Unknown";
    const args = (log.args ?? {}) as Record<string, unknown>;
    const txHash = log.transactionHash ?? "0x";
    const logIndex = log.logIndex ?? 0;
    const id = `${txHash}:${logIndex}`;
    if (state.seenEventIds.has(id)) continue;
    state.seenEventIds.add(id);

    // Maintain human-readable projections for the API.
    if (contract === "CrewRegistry" && eventName === "CrewCreated") {
      const crewId = asNumber(args.crewId);
      state.crews[String(crewId)] = {
        id: crewId,
        name: asString(args.name),
        captain: asString(args.captain),
        active: true,
      };
    } else if (contract === "CrewRegistry" && eventName === "CrewActiveUpdated") {
      const crewId = asNumber(args.crewId);
      const existing = state.crews[String(crewId)];
      if (existing) existing.active = Boolean(args.active);
    } else if (contract === "TemplateRegistry" && eventName === "TemplateCreated") {
      const tokenId = asNumber(args.tokenId);
      const royalty = asString(args.royaltyPerUse, "0");
      state.templates[String(tokenId)] = {
        id: tokenId,
        creator: asString(args.creator),
        width: asNumber(args.width),
        height: asNumber(args.height),
        royaltyPerUse: royalty,
        royaltyUsdg: formatUnits(BigInt(royalty), 6),
        builtin: Boolean(args.builtin),
        uses: 0,
      };
    } else if (contract === "TemplateRegistry" && eventName === "TemplateUsed") {
      const tokenId = asNumber(args.tokenId);
      const existing = state.templates[String(tokenId)];
      if (existing) existing.uses = asNumber(args.uses);
    }

    state.events.push({
      id,
      contract,
      eventName,
      blockNumber: asString(log.blockNumber, "0"),
      txHash,
      logIndex,
      args: jsonSafe(args) as Record<string, Json>,
      indexedAt: Date.now(),
    });
  }
  trimEvents();
}

async function fetchLogs(fromBlock: bigint, toBlock: bigint): Promise<void> {
  if (contracts.game) {
    const logs = await client.getContractEvents({
      address: contracts.game,
      abi: pixoGameAbi,
      fromBlock,
      toBlock,
    });
    ingest("PixoGame", logs as readonly RawEventLog[]);
  }
  if (contracts.crews) {
    const logs = await client.getContractEvents({
      address: contracts.crews,
      abi: crewRegistryAbi,
      fromBlock,
      toBlock,
    });
    ingest("CrewRegistry", logs as readonly RawEventLog[]);
  }
  if (contracts.templates) {
    const logs = await client.getContractEvents({
      address: contracts.templates,
      abi: templateRegistryAbi,
      fromBlock,
      toBlock,
    });
    ingest("TemplateRegistry", logs as readonly RawEventLog[]);
  }
  if (contracts.seasons) {
    const logs = await client.getContractEvents({
      address: contracts.seasons,
      abi: seasonManagerAbi,
      fromBlock,
      toBlock,
    });
    ingest("SeasonManager", logs as readonly RawEventLog[]);
  }
}

// ---------------------------------------------------------------------------
// On-chain reads (authoritative walls / season / pools)
// ---------------------------------------------------------------------------

async function refreshWalls(): Promise<void> {
  if (!contracts.wallEngine) return;
  const engine = contracts.wallEngine;
  const words = await Promise.all(
    Array.from({ length: WALL_COUNT }, (_, wallId) =>
      client.readContract({
        address: engine,
        abi: wallEngineAbi,
        functionName: "wallWords",
        args: [BigInt(wallId)],
      }),
    ),
  );
  state.walls = words.map((w) => decodeWall(w as readonly bigint[]));
  const leaders: Record<string, number> = {};
  const painted: number[] = [];
  state.walls.forEach((wall, i) => {
    leaders[String(i)] = deriveLeader(wall);
    painted.push(wall.reduce((n, c) => (c !== 0 ? n + 1 : n), 0));
  });
  state.wallLeaders = leaders;
  state.wallsPainted = painted;
}

async function refreshSeason(): Promise<void> {
  if (!contracts.seasons) return;
  const seasons = contracts.seasons;
  const seasonId = await client.readContract({
    address: seasons,
    abi: seasonManagerAbi,
    functionName: "currentSeasonId",
  });
  if (seasonId === 0n) {
    state.season = null;
    state.pools = {};
    state.champions = {};
    return;
  }

  const [startAt, endAt, settled] = await client.readContract({
    address: seasons,
    abi: seasonManagerAbi,
    functionName: "seasons",
    args: [seasonId],
  });
  const now = Math.floor(Date.now() / 1000);
  state.season = {
    id: Number(seasonId),
    startAt: Number(startAt),
    endAt: Number(endAt),
    settled,
    active: !settled && now >= Number(startAt) && now < Number(endAt),
    secondsLeft: Math.max(0, Number(endAt) - now),
  };

  const poolResults = await Promise.all(
    Array.from({ length: WALL_COUNT }, (_, wallId) =>
      client.readContract({
        address: seasons,
        abi: seasonManagerAbi,
        functionName: "pools",
        args: [seasonId, BigInt(wallId)],
      }),
    ),
  );
  state.pools = {};
  poolResults.forEach((value, wallId) => {
    state.pools[String(wallId)] = { baseUnits: value.toString(), usdg: formatUsdg(value) };
  });

  if (settled) {
    const champions = await Promise.all(
      Array.from({ length: WALL_COUNT }, (_, wallId) =>
        client.readContract({
          address: seasons,
          abi: seasonManagerAbi,
          functionName: "championCrew",
          args: [seasonId, BigInt(wallId)],
        }),
      ),
    );
    state.champions = {};
    champions.forEach((crewId, wallId) => {
      state.champions[String(wallId)] = Number(crewId);
    });
  } else {
    state.champions = {};
  }
}

async function poll(): Promise<void> {
  const latest = await client.getBlockNumber();
  if (!initialized) {
    nextBlock = nextBlock ?? (latest > BACKFILL_BLOCKS ? latest - BACKFILL_BLOCKS : 0n);
    initialized = true;
  }

  while (nextBlock !== null && nextBlock <= latest) {
    const toBlock = nextBlock + CHUNK_SIZE - 1n > latest ? latest : nextBlock + CHUNK_SIZE - 1n;
    await fetchLogs(nextBlock, toBlock);
    nextBlock = toBlock + 1n;
  }

  await Promise.all([refreshWalls().catch((e) => logReadError("walls", e)), refreshSeason().catch((e) => logReadError("season", e))]);
  state.updatedAt = Date.now();
  state.lastBlock = latest.toString();
  state.rpcOk = true;
  state.lastError = null;
}

function logReadError(part: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`[pixo-indexer] ${part} read failed: ${message}`);
}

async function loop(): Promise<void> {
  try {
    await poll();
  } catch (error) {
    state.rpcOk = false;
    state.lastError = error instanceof Error ? error.message : String(error);
    console.warn(`[pixo-indexer] poll failed: ${state.lastError}`);
  }
  setTimeout(loop, POLL_MS);
}

// ---------------------------------------------------------------------------
// HTTP API
// ---------------------------------------------------------------------------

function publicState() {
  return {
    chainId: state.chainId,
    updatedAt: state.updatedAt,
    startedAt: state.startedAt,
    lastBlock: state.lastBlock,
    rpcOk: state.rpcOk,
    lastError: state.lastError,
    contracts: {
      pixoGame: contracts.game,
      crewRegistry: contracts.crews,
      templateRegistry: contracts.templates,
      seasonManager: contracts.seasons,
      wallEngine: contracts.wallEngine,
    },
    season: state.season,
    pools: state.pools,
    champions: state.champions,
    wallLeaders: state.wallLeaders,
    wallsPainted: state.wallsPainted,
    crews: state.crews,
    templates: state.templates,
    recentEvents: state.events.slice(0, 25),
  };
}

function sendJson(res: import("node:http").ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" });
    res.end();
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }
  if (url.pathname === "/health") {
    sendJson(res, 200, {
      ok: true,
      chainId: state.chainId,
      rpcOk: state.rpcOk,
      lastBlock: state.lastBlock,
      updatedAt: state.updatedAt,
    });
    return;
  }
  if (url.pathname === "/state") {
    sendJson(res, 200, publicState());
    return;
  }
  if (url.pathname === "/walls") {
    sendJson(res, 200, { walls: state.walls, leaders: state.wallLeaders, painted: state.wallsPainted });
    return;
  }
  if (url.pathname === "/events") {
    const rawLimit = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(rawLimit) ? Math.min(MAX_EVENTS, Math.max(1, Math.floor(rawLimit))) : 50;
    sendJson(res, 200, { count: state.events.length, events: state.events.slice(0, limit) });
    return;
  }
  sendJson(res, 404, {
    error: "Not found",
    routes: ["/health", "/state", "/walls", "/events?limit=50"],
  });
});

server.listen(PORT, () => {
  const configured = Object.entries(contracts)
    .filter(([, v]) => v)
    .map(([k]) => k);
  console.log(`[pixo-indexer] listening on http://localhost:${PORT}`);
  console.log(`[pixo-indexer] chain ${CHAIN_ID} · rpc ${RPC_URL}`);
  console.log(`[pixo-indexer] contracts configured: ${configured.length ? configured.join(", ") : "none (empty state mode)"}`);
  void loop();
});

function shutdown() {
  console.log("\n[pixo-indexer] shutting down");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
