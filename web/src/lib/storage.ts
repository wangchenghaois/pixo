import { DISTRICTS, STATE_VERSION, STORAGE_KEY, TEMPLATE_BY_ID } from "./data";
import { createInitialState } from "./seed";
import type { Crew, GameState, StrokeEvent } from "./types";

/**
 * Defensive loader for the local demo state.
 *
 * localStorage can contain data from an older build, a partial write or hand-edited values.
 * Every field is validated and merged with defaults so a stale/broken blob can never crash a page.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function numOr(value: unknown, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function sanitizeCrew(value: unknown): Crew | null {
  if (!isRecord(value)) return null;
  const id = isFiniteNumber(value.id) ? Math.floor(value.id) : NaN;
  if (!Number.isInteger(id) || id < 1 || id > 4095) return null;
  const name =
    typeof value.name === "string" && value.name.trim().length > 0 ? value.name.trim().slice(0, 32) : `Crew ${id}`;
  const color =
    typeof value.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value.color) ? value.color : "#ffd400";
  const crew: Crew = { id, name, color };
  if (value.isPlayer === true) crew.isPlayer = true;
  if (value.demoRival === true) crew.demoRival = true;
  return crew;
}

function sanitizeWalls(value: unknown, fallback: number[][]): number[][] {
  if (!Array.isArray(value) || value.length !== DISTRICTS.length) return fallback;
  const walls: number[][] = [];
  for (let w = 0; w < value.length; w++) {
    const wall = value[w];
    if (!Array.isArray(wall) || wall.length !== 1024) return fallback;
    const clean = new Array<number>(1024);
    for (let i = 0; i < 1024; i++) {
      const cell = wall[i];
      if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell > 65535) return fallback;
      clean[i] = cell;
    }
    walls.push(clean);
  }
  return walls;
}

function sanitizePools(value: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (!isRecord(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const wallId = Number(key);
    if (!Number.isInteger(wallId) || wallId < 0 || wallId >= DISTRICTS.length) continue;
    if (isFiniteNumber(raw) && raw > 0) out[wallId] = round2(raw);
  }
  return out;
}

function sanitizeTemplateUses(value: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (!isRecord(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const id = Number(key);
    if (TEMPLATE_BY_ID[id] && isFiniteNumber(raw) && raw >= 0) out[id] = Math.floor(raw);
  }
  return out;
}

function sanitizeScores(value: unknown, crews: Crew[]): Record<number, number> {
  const out: Record<number, number> = {};
  for (const crew of crews) {
    const raw = isRecord(value) ? (value[crew.id] ?? value[String(crew.id)]) : undefined;
    out[crew.id] = isFiniteNumber(raw) && raw >= 0 ? Math.floor(raw) : 0;
  }
  return out;
}

function sanitizeEvents(value: unknown): StrokeEvent[] {
  if (!Array.isArray(value)) return [];
  const out: StrokeEvent[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const { id, ts, wallId, crewId, member, templateId, x, y, cells, cost, royalty, kind } = raw;
    if (
      !isFiniteNumber(id) ||
      !isFiniteNumber(ts) ||
      !isFiniteNumber(wallId) ||
      wallId < 0 ||
      wallId >= DISTRICTS.length ||
      !isFiniteNumber(crewId) ||
      !isFiniteNumber(templateId) ||
      !isFiniteNumber(x) ||
      !isFiniteNumber(y) ||
      !isFiniteNumber(cells) ||
      !isFiniteNumber(cost) ||
      !isFiniteNumber(royalty)
    ) {
      continue;
    }
    if (member !== "you" && member !== "rival") continue;
    if (kind !== "seed" && kind !== "player" && kind !== "rival") continue;
    out.push({ id, ts, wallId, crewId, member, templateId, x, y, cells, cost, royalty, kind });
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, 40);
}

export function sanitizeState(raw: unknown, now = Date.now()): GameState | null {
  if (!isRecord(raw)) return null;
  if (raw.version !== STATE_VERSION) return null;

  const fallback = createInitialState(now);

  const parsedCrews = Array.isArray(raw.crews)
    ? raw.crews.map(sanitizeCrew).filter((crew): crew is Crew => crew !== null)
    : [];
  const seen = new Set<number>();
  const uniqueCrews = (parsedCrews.length > 0 ? parsedCrews : fallback.crews).filter((crew) => {
    if (seen.has(crew.id)) return false;
    seen.add(crew.id);
    return true;
  });

  const activeCrewId =
    isFiniteNumber(raw.activeCrewId) && uniqueCrews.some((crew) => crew.id === raw.activeCrewId)
      ? Math.floor(raw.activeCrewId)
      : uniqueCrews[0].id;
  const crews = uniqueCrews.map((crew) => ({ ...crew, isPlayer: crew.id === activeCrewId }));

  const pools = raw.pools === undefined ? fallback.pools : sanitizePools(raw.pools);
  const events = sanitizeEvents(raw.events);
  const poolSum = round2(Object.values(pools).reduce((sum, value) => sum + value, 0));

  return {
    version: STATE_VERSION,
    activeCrewId,
    crews,
    walls: sanitizeWalls(raw.walls, fallback.walls),
    paint: Math.max(0, Math.floor(numOr(raw.paint, fallback.paint))),
    usdg: Math.max(0, round2(numOr(raw.usdg, fallback.usdg))),
    lastFaucetAt: Math.max(0, numOr(raw.lastFaucetAt, 0)),
    seasonId: Math.max(1, Math.floor(numOr(raw.seasonId, fallback.seasonId))),
    seasonStartedAt: numOr(raw.seasonStartedAt, fallback.seasonStartedAt),
    seasonEndsAt: numOr(raw.seasonEndsAt, fallback.seasonEndsAt),
    pools,
    crewScore: sanitizeScores(raw.crewScore, crews),
    userScore: sanitizeScores(raw.userScore, crews),
    templateUses: sanitizeTemplateUses(raw.templateUses),
    events,
    nextEventId: Math.max(Math.floor(numOr(raw.nextEventId, 1)), (events[0]?.id ?? 0) + 1),
    rivalActivity: typeof raw.rivalActivity === "boolean" ? raw.rivalActivity : true,
    sponsoredTotal: isFiniteNumber(raw.sponsoredTotal) ? Math.max(0, round2(raw.sponsoredTotal)) : poolSum,
    spraysTotal: Math.max(0, Math.floor(numOr(raw.spraysTotal, fallback.spraysTotal))),
  };
}

/** Load the persisted demo state, falling back to a fresh seeded board when anything is off. */
export function loadStoredState(): GameState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const sanitized = sanitizeState(JSON.parse(raw) as unknown);
      if (sanitized) return sanitized;
    }
  } catch {
    // Corrupt JSON / unavailable storage: start fresh.
  }
  return createInitialState();
}
