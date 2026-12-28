import type { Crew, District, TemplateDef } from "./types";

/** Same 16-colour palette as the Stylus WallEngine. Index = colour index. */
export const PALETTE = [
  "#111111", // 0 black
  "#f5f0e6", // 1 off-white
  "#ff3b30", // 2 red
  "#ffcc00", // 3 yellow
  "#ff8a00", // 4 orange
  "#34c759", // 5 green
  "#00c7be", // 6 teal
  "#30b0c7", // 7 sky
  "#007aff", // 8 blue
  "#5856d6", // 9 indigo
  "#af52de", // 10 purple
  "#ff2d55", // 11 pink
  "#a2845e", // 12 brown
  "#8e8e93", // 13 gray
  "#d4d4d4", // 14 light gray
  "#1f3a93", // 15 navy
] as const;

export const ARBITRUM_ONE_CHAIN_ID = 42161;
export const ARBITRUM_SEPOLIA_CHAIN_ID = 421614;
export const USDG_ARBITRUM_ONE = "0x004B506865409877C9fA29bfb1ebA929984B9bbC";
export const USDG_DECIMALS = 6;
export const DISPLAY_WALLET = "0x47193859ec1a551543f5D70B4D7Cd693731e9aaD";

export const INITIAL_CREWS: Crew[] = [
  { id: 1, name: "Bloco do Sul", color: "#ffd400", isPlayer: true },
  { id: 2, name: "Os Reis", color: "#ff3b30", demoRival: true },
  { id: 3, name: "Pixação Selvagem", color: "#34c759", demoRival: true },
  { id: 4, name: "Vila Crew", color: "#38a3ff", demoRival: true },
  { id: 5, name: "Coletivo Luz", color: "#ff2d55", demoRival: true },
];

export const DISTRICTS: District[] = [
  { id: 0, name: "Sé", tagline: "Marco zero", zone: "Centro" },
  { id: 1, name: "República", tagline: "Centro vivo", zone: "Centro" },
  { id: 2, name: "Liberdade", tagline: "Oriente na cidade", zone: "Centro" },
  { id: 3, name: "Bela Vista", tagline: "Bixiga", zone: "Centro" },
  { id: 4, name: "Vila Madalena", tagline: "Muros e ateliês", zone: "Zona Oeste" },
  { id: 5, name: "Pinheiros", tagline: "Oeste elétrico", zone: "Zona Oeste" },
  { id: 6, name: "Santana", tagline: "Zona Norte", zone: "Zona Norte" },
  { id: 7, name: "Ipiranga", tagline: "O grito", zone: "Zona Sudeste" },
];

/**
 * Official templates, ids 1..10, mirroring `contracts/script/Deploy.s.sol`.
 * Cells: 0 = untouched, 1..16 = colour index + 1.
 */
export const TEMPLATES: TemplateDef[] = [
  {
    id: 1,
    name: "Moldura",
    glyph: "FRAME",
    width: 4,
    height: 4,
    cells: [3, 3, 3, 3, 3, 2, 2, 3, 3, 2, 2, 3, 3, 3, 3, 3],
    royalty: 0,
    blurb: "A clean red frame to plant a flag. Free for every crew.",
  },
  {
    id: 2,
    name: "Estrela",
    glyph: "STAR",
    width: 3,
    height: 3,
    cells: [0, 4, 0, 4, 4, 4, 0, 4, 0],
    royalty: 0,
    blurb: "The classic yellow star marker. Cheap, loud, yours.",
  },
  {
    id: 3,
    name: "Coração",
    glyph: "HEART",
    width: 5,
    height: 4,
    cells: [0, 3, 0, 3, 0, 3, 3, 3, 3, 3, 0, 3, 3, 3, 0, 0, 0, 3, 0, 0],
    royalty: 0,
    blurb: "A red heart for the block. Hits 11 cells in one move.",
  },
  {
    id: 4,
    name: "Raio",
    glyph: "BOLT",
    width: 3,
    height: 5,
    cells: [0, 4, 4, 4, 4, 0, 0, 4, 0, 0, 4, 4, 4, 4, 0],
    royalty: 0,
    blurb: "A yellow bolt running down the wall. Fast vertical cover.",
  },
  {
    id: 5,
    name: "Xadrez",
    glyph: "CHECKER",
    width: 4,
    height: 2,
    cells: [1, 2, 1, 2, 2, 1, 2, 1],
    royalty: 0,
    blurb: "Black-and-white checker strip. Eight cells, zero royalty.",
  },
  {
    id: 6,
    name: "Cruz",
    glyph: "CROSS",
    width: 5,
    height: 5,
    cells: [0, 0, 6, 0, 0, 0, 0, 6, 0, 0, 6, 6, 6, 6, 6, 0, 0, 6, 0, 0, 0, 0, 6, 0, 0],
    royalty: 0.25,
    blurb: "Green cross, 9 cells. The creator earns 0.25 USDG each use.",
  },
  {
    id: 7,
    name: "Onda",
    glyph: "WAVE",
    width: 6,
    height: 3,
    cells: [9, 9, 0, 0, 8, 8, 0, 9, 9, 8, 8, 0, 0, 0, 7, 7, 0, 0],
    royalty: 0.25,
    blurb: "A blue wave rolling across the wall. 10 cells of horizontal push.",
  },
  {
    id: 8,
    name: "Pixo Tag",
    glyph: "PIXO",
    width: 6,
    height: 3,
    cells: [1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0],
    royalty: 0.25,
    blurb: "A slanted black tag rhythm. Nine cells of pure pixação.",
  },
  {
    id: 9,
    name: "Sol",
    glyph: "SUN",
    width: 5,
    height: 5,
    cells: [0, 0, 4, 0, 0, 4, 0, 5, 0, 4, 0, 5, 4, 5, 0, 4, 0, 5, 0, 4, 0, 0, 4, 0, 0],
    royalty: 0.25,
    blurb: "A yellow-orange sun. 11 cells, warm colours, hard to miss.",
  },
  {
    id: 10,
    name: "Olho",
    glyph: "EYE",
    width: 5,
    height: 3,
    cells: [0, 14, 0, 14, 0, 14, 2, 9, 2, 14, 0, 14, 0, 14, 0],
    royalty: 0.25,
    blurb: "A watchful eye in grey, white and blue. 9 cells.",
  },
];

export const TEMPLATE_BY_ID: Record<number, TemplateDef> = Object.fromEntries(
  TEMPLATES.map((t) => [t.id, t]),
);

export const DEMO_INITIAL = {
  paint: 260,
  usdg: 40,
  pools: { 0: 25, 2: 10, 4: 15, 6: 5 } as Record<number, number>,
  wallet: DISPLAY_WALLET,
} as const;

export const STORAGE_KEY = "pixo-local-demo-v1";
export const STATE_VERSION = 1;
