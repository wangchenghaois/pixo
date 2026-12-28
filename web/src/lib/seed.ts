import {
  DEMO_INITIAL,
  INITIAL_CREWS,
  STATE_VERSION,
  TEMPLATES,
  TEMPLATE_BY_ID,
} from "./data";
import {
  applyPlacement,
  clampAnchor,
  quotePlacement,
  topCrew,
} from "./game";
import type { GameState, StrokeEvent } from "./types";

/** Tiny deterministic PRNG so the seeded demo board is reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SeedPlacement {
  wallId: number;
  crewId: number;
  templateId: number;
  x: number;
  y: number;
  cost: number;
  cells: number;
  royalty: number;
}

/** Which crew should lead each district on the seeded board. */
const SEED_LEADERS = [1, 2, 3, 4, 1, 5, 2, 3];
/** Crews that can paint during seeding (player crew = 1, rivals = 2..5). */
const ALL_CREWS = [1, 2, 3, 4, 5];

export function createInitialState(now = Date.now()): GameState {
  const rng = mulberry32(0x5049584f);
  const walls: number[][] = Array.from({ length: 8 }, () => new Array<number>(1024).fill(0));
  const crewScore: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const userScore: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const templateUses: Record<number, number> = {};
  const placements: SeedPlacement[] = [];

  const place = (wallId: number, crewId: number, templateId: number, rawX: number, rawY: number) => {
    const tpl = TEMPLATE_BY_ID[templateId];
    const { x, y } = clampAnchor(tpl, rawX, rawY);
    const q = quotePlacement(walls[wallId], tpl, x, y, crewId);
    walls[wallId] = applyPlacement(walls[wallId], tpl, x, y, crewId);
    crewScore[crewId] = (crewScore[crewId] ?? 0) + q.cells;
    templateUses[templateId] = (templateUses[templateId] ?? 0) + 1;
    placements.push({ wallId, crewId, templateId, x, y, cost: q.cost, cells: q.cells, royalty: tpl.royalty });
  };

  // 1. Scatter a lively mix across every district.
  for (let wallId = 0; wallId < 8; wallId++) {
    for (let i = 0; i < 20; i++) {
      const crewId = ALL_CREWS[Math.floor(rng() * ALL_CREWS.length)];
      const tpl = TEMPLATES[Math.floor(rng() * TEMPLATES.length)];
      place(
        wallId,
        crewId,
        tpl.id,
        Math.floor(rng() * (33 - tpl.width)),
        Math.floor(rng() * (33 - tpl.height)),
      );
    }
  }

  // 2. Make sure each district has the intended seeded leader.
  for (let wallId = 0; wallId < 8; wallId++) {
    const leader = SEED_LEADERS[wallId];
    let guard = 0;
    while (topCrew(walls[wallId]) !== leader && guard < 24) {
      const tpl = TEMPLATES[Math.floor(rng() * TEMPLATES.length)];
      place(
        wallId,
        leader,
        tpl.id,
        Math.floor(rng() * (33 - tpl.width)),
        Math.floor(rng() * (33 - tpl.height)),
      );
      guard++;
    }
  }

  // The player's crew (id 1) gets credit for all of its seeded cells.
  userScore[1] = crewScore[1];

  // Seed recent activity from the final placements.
  const horizon = placements.slice(-14);
  const events: StrokeEvent[] = horizon.map((p, idx) => ({
    id: idx + 1,
    ts: now - (horizon.length - idx) * 47_000,
    wallId: p.wallId,
    crewId: p.crewId,
    member: p.crewId === 1 ? "you" : "rival",
    templateId: p.templateId,
    x: p.x,
    y: p.y,
    cells: p.cells,
    cost: p.cost,
    royalty: p.royalty,
    kind: "seed" as const,
  }));

  const pools = { ...DEMO_INITIAL.pools };
  const sponsoredTotal = Object.values(pools).reduce((a, b) => a + b, 0);

  return {
    version: STATE_VERSION,
    activeCrewId: 1,
    crews: INITIAL_CREWS.map((c) => ({ ...c })),
    walls,
    paint: DEMO_INITIAL.paint,
    usdg: DEMO_INITIAL.usdg,
    lastFaucetAt: 0,
    seasonId: 1,
    seasonStartedAt: now,
    seasonEndsAt: now + 7 * 24 * 60 * 60 * 1000,
    pools,
    crewScore,
    userScore,
    templateUses,
    events,
    nextEventId: events.length + 1,
    rivalActivity: true,
    sponsoredTotal,
    spraysTotal: placements.length,
  };
}

/** One simulated rival move. Pure function: returns the same state if nothing should happen. */
export function runRivalSpray(state: GameState, now = Date.now()): GameState {
  if (!state.rivalActivity || now >= state.seasonEndsAt) return state;
  const rivals = state.crews.filter((c) => c.demoRival);
  if (rivals.length === 0) return state;

  const crew = rivals[Math.floor(Math.random() * rivals.length)];
  const template = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
  const wallId = Math.floor(Math.random() * 8);
  const { x, y } = clampAnchor(
    template,
    Math.floor(Math.random() * (33 - template.width)),
    Math.floor(Math.random() * (33 - template.height)),
  );
  const q = quotePlacement(state.walls[wallId], template, x, y, crew.id);
  if (q.cells === 0) return state;

  const nextWalls = state.walls.slice();
  nextWalls[wallId] = applyPlacement(state.walls[wallId], template, x, y, crew.id);

  const event: StrokeEvent = {
    id: state.nextEventId,
    ts: now,
    wallId,
    crewId: crew.id,
    member: "rival",
    templateId: template.id,
    x,
    y,
    cells: q.cells,
    cost: q.cost,
    royalty: template.royalty,
    kind: "rival",
  };

  return {
    ...state,
    walls: nextWalls,
    crewScore: { ...state.crewScore, [crew.id]: (state.crewScore[crew.id] ?? 0) + q.cells },
    templateUses: {
      ...state.templateUses,
      [template.id]: (state.templateUses[template.id] ?? 0) + 1,
    },
    events: [event, ...state.events].slice(0, 40),
    nextEventId: state.nextEventId + 1,
    spraysTotal: state.spraysTotal + 1,
  };
}
