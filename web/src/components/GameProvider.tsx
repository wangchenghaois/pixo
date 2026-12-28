"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  CREDITS_PER_USDG,
  DAILY_FAUCET,
  FAUCET_COOLDOWN_MS,
  MIN_PACK_USDG,
  applyPlacement,
  clampAnchor,
  quotePlacement,
} from "@/lib/game";
import { STORAGE_KEY, STATE_VERSION, TEMPLATE_BY_ID, DEMO_INITIAL } from "@/lib/data";
import { createInitialState, runRivalSpray } from "@/lib/seed";
import type { Crew, GameState, Quote, StrokeEvent } from "@/lib/types";

type ActionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

export interface SprayResult {
  quote: Quote;
  royalty: number;
  x: number;
  y: number;
  templateId: number;
}

interface GameContextValue {
  state: GameState;
  now: number;
  activeCrew: Crew;
  spray: (input: { wallId: number; templateId: number; x: number; y: number }) => ActionResult<SprayResult>;
  claimDailyPaint: () => ActionResult<number>;
  buyPaint: (usdgAmount: number) => ActionResult<number>;
  addTestUsdg: (amount?: number) => void;
  sponsorPool: (wallId: number, amount: number) => ActionResult<number>;
  setActiveCrew: (crewId: number) => ActionResult;
  createCrew: (name: string) => ActionResult<number>;
  setRivalActivity: (on: boolean) => void;
  startNextSeason: () => ActionResult<number>;
  endSeasonNow: () => void;
  resetDemo: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error("useGame must be used inside GameProvider");
  return ctx;
}

type UpdateOutcome = { next: GameState; value?: unknown } | { error: string };

const RIVAL_INTERVAL_MS = 6500;
const SEASON_LENGTH_MS = 7 * 24 * 60 * 60 * 1000;
const NEW_CREW_COLORS = ["#ff8a00", "#00c7be", "#38a3ff", "#ff2d55", "#af52de", "#34c759", "#ffd400"];

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GameState | null>(null);
  const [now, setNow] = useState(0);
  const stateRef = useRef<GameState | null>(null);

  // Load persisted demo state after mount (never on the server / during hydration).
  useEffect(() => {
    let initial: GameState;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GameState>;
        const valid =
          parsed &&
          parsed.version === STATE_VERSION &&
          Array.isArray(parsed.walls) &&
          parsed.walls.length === 8 &&
          Array.isArray(parsed.crews) &&
          typeof parsed.paint === "number" &&
          typeof parsed.usdg === "number";
        initial = valid ? (parsed as GameState) : createInitialState();
      } else {
        initial = createInitialState();
      }
    } catch {
      initial = createInitialState();
    }
    stateRef.current = initial;
    setState(initial);
    setNow(Date.now());
  }, []);

  // Persist every change.
  useEffect(() => {
    if (!state) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage may be unavailable (private mode / quota); the demo still works in memory.
    }
  }, [state]);

  // 1-second clock for countdowns and relative timestamps.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const update = useCallback((fn: (prev: GameState) => UpdateOutcome) => {
    const prev = stateRef.current;
    if (!prev) return { ok: false as const, error: "Still loading the walls." };
    const out = fn(prev);
    if ("error" in out) return { ok: false as const, error: out.error };
    stateRef.current = out.next;
    setState(out.next);
    return { ok: true as const, value: out.value };
  }, []);

  // Simulated rival activity (local demo only; no chain transactions).
  const rivalOn = state?.rivalActivity ?? false;
  useEffect(() => {
    if (!rivalOn) return;
    const id = window.setInterval(() => {
      update((prev) => ({ next: runRivalSpray(prev, Date.now()) }));
    }, RIVAL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [rivalOn, update]);

  const spray = useCallback(
    (input: { wallId: number; templateId: number; x: number; y: number }): ActionResult<SprayResult> => {
      const template = TEMPLATE_BY_ID[input.templateId];
      if (!template) return { ok: false, error: "Unknown stencil." };
      if (input.wallId < 0 || input.wallId > 7) return { ok: false, error: "Unknown district." };

      const res = update((prev) => {
        const timestamp = Date.now();
        if (timestamp >= prev.seasonEndsAt) {
          return { error: "This season has ended. Start the next season in Rewards." };
        }
        const crewId = prev.activeCrewId;
        const { x, y } = clampAnchor(template, input.x, input.y);
        const quote = quotePlacement(prev.walls[input.wallId], template, x, y, crewId);
        if (quote.cells === 0) return { error: "That stencil has no paint cells." };
        if (prev.paint < quote.cost) {
          const need = quote.cost - prev.paint;
          return { error: `Not enough paint: need ${need} more. Claim the daily faucet or buy a pack.` };
        }
        const royalty = template.royalty;
        if (prev.usdg < royalty) {
          return {
            error: `Not enough USDG for this stencil's ${royalty.toFixed(2)} USDG royalty. Top up in Rewards.`,
          };
        }

        const walls = prev.walls.slice();
        walls[input.wallId] = applyPlacement(prev.walls[input.wallId], template, x, y, crewId);

        const event: StrokeEvent = {
          id: prev.nextEventId,
          ts: timestamp,
          wallId: input.wallId,
          crewId,
          member: "you",
          templateId: template.id,
          x,
          y,
          cells: quote.cells,
          cost: quote.cost,
          royalty,
          kind: "player",
        };

        return {
          next: {
            ...prev,
            walls,
            paint: prev.paint - quote.cost,
            usdg: prev.usdg - royalty,
            crewScore: { ...prev.crewScore, [crewId]: (prev.crewScore[crewId] ?? 0) + quote.cells },
            userScore: { ...prev.userScore, [crewId]: (prev.userScore[crewId] ?? 0) + quote.cells },
            templateUses: {
              ...prev.templateUses,
              [template.id]: (prev.templateUses[template.id] ?? 0) + 1,
            },
            events: [event, ...prev.events].slice(0, 40),
            nextEventId: prev.nextEventId + 1,
            spraysTotal: prev.spraysTotal + 1,
          },
          value: { quote, royalty, x, y, templateId: template.id } satisfies SprayResult,
        };
      });

      if (!res.ok) return res;
      return { ok: true, value: res.value as SprayResult };
    },
    [update],
  );

  const claimDailyPaint = useCallback((): ActionResult<number> => {
    const res = update((prev) => {
      const timestamp = Date.now();
      if (prev.lastFaucetAt !== 0 && timestamp < prev.lastFaucetAt + FAUCET_COOLDOWN_MS) {
        return { error: "Daily paint is still on cooldown." };
      }
      return {
        next: { ...prev, paint: prev.paint + DAILY_FAUCET, lastFaucetAt: timestamp },
        value: DAILY_FAUCET,
      };
    });
    return res.ok ? { ok: true, value: res.value as number } : res;
  }, [update]);

  const buyPaint = useCallback(
    (usdgAmount: number): ActionResult<number> => {
      const res = update((prev) => {
        if (!Number.isFinite(usdgAmount) || usdgAmount < MIN_PACK_USDG) {
          return { error: `Minimum pack is ${MIN_PACK_USDG.toFixed(2)} USDG.` };
        }
        if (prev.usdg + 1e-9 < usdgAmount) {
          return { error: "Not enough USDG. Add test USDG below (demo only)." };
        }
        const credits = Math.floor(usdgAmount * CREDITS_PER_USDG);
        if (credits < 1) return { error: "Amount too small." };
        return {
          next: {
            ...prev,
            usdg: Math.round((prev.usdg - usdgAmount) * 100) / 100,
            paint: prev.paint + credits,
          },
          value: credits,
        };
      });
      return res.ok ? { ok: true, value: res.value as number } : res;
    },
    [update],
  );

  const addTestUsdg = useCallback(
    (amount = 25) => {
      update((prev) => ({ next: { ...prev, usdg: Math.round((prev.usdg + amount) * 100) / 100 } }));
    },
    [update],
  );

  const sponsorPool = useCallback(
    (wallId: number, amount: number): ActionResult<number> => {
      const res = update((prev) => {
        if (wallId < 0 || wallId > 7) return { error: "Unknown district." };
        if (Date.now() >= prev.seasonEndsAt) return { error: "The season has ended; start the next one first." };
        if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter a positive USDG amount." };
        if (prev.usdg + 1e-9 < amount) return { error: "Not enough USDG. Add test USDG below (demo only)." };
        return {
          next: {
            ...prev,
            usdg: Math.round((prev.usdg - amount) * 100) / 100,
            pools: { ...prev.pools, [wallId]: (prev.pools[wallId] ?? 0) + amount },
            sponsoredTotal: prev.sponsoredTotal + amount,
          },
          value: amount,
        };
      });
      return res.ok ? { ok: true, value: res.value as number } : res;
    },
    [update],
  );

  const setActiveCrew = useCallback(
    (crewId: number): ActionResult => {
      const res = update((prev) => {
        if (!prev.crews.some((c) => c.id === crewId)) return { error: "Crew not found." };
        if (prev.activeCrewId === crewId) return { next: prev };
        return {
          next: {
            ...prev,
            activeCrewId: crewId,
            crews: prev.crews.map((c) => ({ ...c, isPlayer: c.id === crewId })),
          },
        };
      });
      return res.ok ? { ok: true, value: undefined } : res;
    },
    [update],
  );

  const createCrew = useCallback(
    (rawName: string): ActionResult<number> => {
      const name = rawName.trim().replace(/\s+/g, " ");
      const res = update((prev) => {
        if (name.length < 2 || name.length > 32) return { error: "Crew name must be 2–32 characters." };
        if (prev.crews.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
          return { error: "That crew name is already taken." };
        }
        const maxId = prev.crews.reduce((m, c) => Math.max(m, c.id), 0);
        if (maxId >= 4095) return { error: "Crew id limit reached (12-bit engine limit)." };
        const id = maxId + 1;
        const usedColors = new Set(prev.crews.map((c) => c.color.toLowerCase()));
        const color =
          NEW_CREW_COLORS.find((c) => !usedColors.has(c.toLowerCase())) ??
          NEW_CREW_COLORS[id % NEW_CREW_COLORS.length];
        const crew: Crew = { id, name, color, isPlayer: true };
        return {
          next: {
            ...prev,
            activeCrewId: id,
            crews: [...prev.crews.map((c) => ({ ...c, isPlayer: false })), crew],
            crewScore: { ...prev.crewScore, [id]: 0 },
            userScore: { ...prev.userScore, [id]: 0 },
          },
          value: id,
        };
      });
      return res.ok ? { ok: true, value: res.value as number } : res;
    },
    [update],
  );

  const setRivalActivity = useCallback(
    (on: boolean) => {
      update((prev) => ({ next: { ...prev, rivalActivity: on } }));
    },
    [update],
  );

  const startNextSeason = useCallback((): ActionResult<number> => {
    const res = update((prev) => {
      const timestamp = Date.now();
      if (timestamp < prev.seasonEndsAt) {
        return { error: "The current season is still running. Check the countdown." };
      }
      const emptyScore: Record<number, number> = {};
      for (const c of prev.crews) {
        emptyScore[c.id] = 0;
      }
      const nextId = prev.seasonId + 1;
      return {
        next: {
          ...prev,
          walls: Array.from({ length: 8 }, () => new Array<number>(1024).fill(0)),
          seasonId: nextId,
          seasonStartedAt: timestamp,
          seasonEndsAt: timestamp + SEASON_LENGTH_MS,
          pools: {},
          crewScore: { ...emptyScore },
          userScore: { ...emptyScore },
          events: [],
          lastFaucetAt: prev.lastFaucetAt,
        },
        value: nextId,
      };
    });
    return res.ok ? { ok: true, value: res.value as number } : res;
  }, [update]);

  /** Demo helper: move the season end to now so the settlement flow can be previewed. */
  const endSeasonNow = useCallback(() => {
    update((prev) => {
      if (Date.now() >= prev.seasonEndsAt) return { next: prev };
      return { next: { ...prev, seasonEndsAt: Date.now() - 1 } };
    });
  }, [update]);

  const resetDemo = useCallback(() => {
    const fresh = createInitialState(Date.now());
    stateRef.current = fresh;
    setState(fresh);
  }, []);

  const activeCrew = useMemo(() => {
    if (!state) return undefined;
    return state.crews.find((c) => c.id === state.activeCrewId) ?? state.crews[0];
  }, [state]);

  const value = useMemo<GameContextValue | null>(() => {
    if (!state || !activeCrew) return null;
    return {
      state,
      now,
      activeCrew,
      spray,
      claimDailyPaint,
      buyPaint,
      addTestUsdg,
      sponsorPool,
      setActiveCrew,
      createCrew,
      setRivalActivity,
      startNextSeason,
      endSeasonNow,
      resetDemo,
    };
  }, [
    state,
    now,
    activeCrew,
    spray,
    claimDailyPaint,
    buyPaint,
    addTestUsdg,
    sponsorPool,
    setActiveCrew,
    createCrew,
    setRivalActivity,
    startNextSeason,
    endSeasonNow,
    resetDemo,
  ]);

  if (!value) {
    return (
      <div className="splash" role="status" aria-live="polite">
        <div className="splash-mark" aria-hidden="true">
          PIXO
        </div>
        <p className="splash-sub">Tagging the walls…</p>
      </div>
    );
  }

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export { DEMO_INITIAL };
