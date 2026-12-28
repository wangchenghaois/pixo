export interface Crew {
  id: number;
  name: string;
  color: string;
  /** Whether this crew is the player's crew (only one at a time). */
  isPlayer?: boolean;
  /** Demo rival crews are driven by the local simulator, not real users. */
  demoRival?: boolean;
}

export interface District {
  id: number;
  name: string;
  tagline: string;
  zone: string;
}

export interface TemplateDef {
  id: number;
  name: string;
  glyph: string;
  width: number;
  height: number;
  /** Raw cells: 0 = empty, 1..16 = colour index + 1 (same bytes the contract stores). */
  cells: number[];
  /** USDG per use (0 = free). */
  royalty: number;
  blurb: string;
}

export interface StrokeEvent {
  id: number;
  ts: number;
  wallId: number;
  crewId: number;
  member: "you" | "rival";
  templateId: number;
  x: number;
  y: number;
  cells: number;
  cost: number;
  royalty: number;
  kind: "seed" | "player" | "rival";
}

export interface GameState {
  version: number;
  activeCrewId: number;
  crews: Crew[];
  /** 8 walls, each 32x32 = 1024 cells; cell = ownerCrewId * 16 + colourIndex; 0 = empty. */
  walls: number[][];
  paint: number;
  usdg: number;
  lastFaucetAt: number;
  seasonId: number;
  seasonStartedAt: number;
  seasonEndsAt: number;
  /** wallId -> USDG sponsored for the active season. */
  pools: Record<number, number>;
  /** crewId -> cells sprayed by that crew this season (total contribution score). */
  crewScore: Record<number, number>;
  /** crewId -> cells sprayed by the player for that crew this season. */
  userScore: Record<number, number>;
  templateUses: Record<number, number>;
  events: StrokeEvent[];
  nextEventId: number;
  rivalActivity: boolean;
  sponsoredTotal: number;
  spraysTotal: number;
}

export interface Quote {
  cost: number;
  empty: number;
  own: number;
  enemy: number;
  cells: number;
}
