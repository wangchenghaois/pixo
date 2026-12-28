import { createPublicClient, hexToBytes, http, parseAbi, type Address, type Hex } from "viem";
import { arbitrumSepolia } from "viem/chains";

import { TEMPLATES, TEMPLATE_BY_ID } from "./data";
import type { TemplateDef } from "./types";

/** Live deployment on Arbitrum Sepolia (see docs/DEPLOYMENTS.md). */
export const LIVE_CHAIN_ID = 421614;
export const LIVE_CHAIN_ID_HEX = "0x66EEE";
/** Override with NEXT_PUBLIC_LIVE_RPC_URL at build time for a dedicated RPC endpoint. */
export const LIVE_RPC_URL = process.env.NEXT_PUBLIC_LIVE_RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc";
export const LIVE_EXPLORER = "https://sepolia.arbiscan.io";
export const LIVE_DEPLOY_BLOCK = 341730000n;

export const LIVE_ADDRESSES = {
  wallEngine: "0x128D2773f42644E3D445F00e7DD19BC445AB903F",
  usdg: "0xbE3048aB9F3867D5a7Fd21cCED2f115d7DdD2ED0",
  paintShop: "0xfCE1e5cF623055b38CFb5BebEF00906C2f5c379A",
  crewRegistry: "0x9a9FDC380fd931f7247748F24B122f8352CE7BFe",
  templateRegistry: "0x3492086577B012DCE918918ec70f14979FC8974A",
  seasonManager: "0xdf460b152062C990aB26D2f750f358f9aa6Ed978",
  pixoGame: "0xBD8A2b63F75Fb6Dc3784130E3a6E641b90250D1B",
} as const satisfies Record<string, Address>;

export const livePublicClient = createPublicClient({
  chain: arbitrumSepolia,
  transport: http(LIVE_RPC_URL, { timeout: 20_000, retryCount: 2 }),
});

export const wallEngineAbi = parseAbi([
  "function wallWords(uint256 wallId) view returns (uint256[])",
  "function topCrew(uint256 wallId) view returns (uint32)",
  "function controlShare(uint256 wallId, uint32 crewId) view returns (uint32)",
]);

export const crewRegistryAbi = parseAbi([
  "function createCrew(string name) returns (uint32)",
  "function joinCrew(uint32 crewId)",
  "function leaveCrew()",
  "function crewOf(address) view returns (uint32)",
  "function getCrew(uint32 crewId) view returns ((address captain, string name, uint64 createdAt, bool active))",
  "event CrewCreated(uint32 indexed crewId, address indexed captain, string name)",
]);

export const templateRegistryAbi = parseAbi([
  "function getTemplate(uint256 tokenId) view returns ((address creator, uint32 width, uint32 height, bytes data, uint256 royaltyPerUse, bool approved, bool builtin, uint64 uses))",
  "function claimableRoyalties(address creator) view returns (uint256)",
  "function claimRoyalty() returns (uint256)",
  "event TemplateCreated(uint256 indexed tokenId, address indexed creator, uint32 width, uint32 height, uint256 royaltyPerUse, bool builtin)",
]);

export const paintShopAbi = parseAbi([
  "function claimDailyPaint() returns (uint256)",
  "function buyPaint(uint256 usdgAmount) returns (uint256)",
  "function paintBalance(address user) view returns (uint256)",
  "function lastFaucetAt(address user) view returns (uint256)",
  "function MIN_PURCHASE() view returns (uint256)",
]);

export const usdgAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
]);

export const seasonManagerAbi = parseAbi([
  "function currentSeasonId() view returns (uint256)",
  "function activeSeasonId() view returns (uint256)",
  "function seasons(uint256) view returns (uint64 startAt, uint64 endAt, bool settled)",
  "function pools(uint256 seasonId, uint256 wallId) view returns (uint256)",
  "function contributionScore(uint256 seasonId, uint32 crewId, address member) view returns (uint256)",
  "function championCrew(uint256 seasonId, uint256 wallId) view returns (uint32)",
  "function claimablePrize(uint256 seasonId, uint256 wallId, address member) view returns (uint256)",
  "function claimPrize(uint256 seasonId, uint256 wallId) returns (uint256)",
  "function sponsorPool(uint256 wallId, uint256 amount)",
]);

export const pixoGameAbi = parseAbi([
  "function paint(uint8 wallId, uint256 templateId, uint32 x, uint32 y) returns (uint64)",
  "event StrokePainted(address indexed painter, uint32 indexed crewId, uint8 indexed wallId, uint256 templateId, uint32 x, uint32 y, uint32 width, uint32 height, uint64 cost, uint32 empty, uint32 own, uint32 enemy)",
]);

/** Decode 64 packed words into 1024 cell codes: crewId * 16 + colourIndex. */
export function decodeWallWords(words: readonly bigint[]): number[] {
  const cells: number[] = [];
  for (let row = 0; row < 32; row++) {
    for (let half = 0; half < 2; half++) {
      const word = words[row * 2 + half] ?? 0n;
      for (let i = 0; i < 16; i++) {
        cells.push(Number((word >> BigInt(i * 16)) & 0xffffn));
      }
    }
  }
  return cells;
}

export function toTemplateDef(id: number, onchain: {
  width: number | bigint;
  height: number | bigint;
  data: Hex | string;
  royaltyPerUse: bigint;
  uses?: bigint | number;
}): TemplateDef | null {
  const meta = TEMPLATE_BY_ID[id];
  const width = Number(onchain.width);
  const height = Number(onchain.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  try {
    const bytes = hexToBytes(onchain.data as Hex);
    if (bytes.length !== width * height) return null;
    const cells = Array.from(bytes);
    return {
      id,
      name: meta?.name ?? `Stencil #${id}`,
      glyph: meta?.glyph ?? `#${id}`,
      width,
      height,
      cells,
      royalty: Number(onchain.royaltyPerUse) / 1e6,
      blurb: meta?.blurb ?? "Community stencil",
    };
  } catch {
    return null;
  }
}

export const TEMPLATE_IDS = TEMPLATES.map((t) => t.id);

export interface LiveCrew {
  id: number;
  name: string;
  captain: string;
  active: boolean;
}

export function shortAddr(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function explorerTx(hash: string): string {
  return `${LIVE_EXPLORER}/tx/${hash}`;
}

export function explorerAddress(address: string): string {
  return `${LIVE_EXPLORER}/address/${address}`;
}

/** Extract a readable message from common wallet / viem errors. */
export function readableTxError(error: unknown): string {
  const err = error as { shortMessage?: string; message?: string; cause?: { shortMessage?: string } } | null;
  const raw = err?.shortMessage ?? err?.cause?.shortMessage ?? err?.message ?? "Transaction failed.";
  if (/user rejected|denied transaction/i.test(raw)) return "Transaction rejected in your wallet.";
  if (/insufficient funds/i.test(raw)) return "Not enough Sepolia ETH for gas — use the OpenFaucet link below.";
  const firstLine = raw.split("\n")[0];
  return firstLine.length > 220 ? `${firstLine.slice(0, 217)}…` : firstLine;
}
