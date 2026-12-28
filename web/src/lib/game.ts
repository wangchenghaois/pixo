export const SEASON_SECONDS = 7 * 24 * 60 * 60;
export const BLOCKING_COST = { empty: 1, own: 1, enemy: 2 } as const;
export const DAILY_FAUCET = 100;
export const FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const CREDITS_PER_USDG = 1000;
export const MIN_PACK_USDG = 0.1;

export function ownerOf(code: number): number {
  return Math.floor(code / 16);
}

export function colorIndexOf(code: number): number {
  return code % 16;
}

export function cellsPainted(wall: number[]): number {
  let n = 0;
  for (let i = 0; i < wall.length; i++) if (wall[i] !== 0) n++;
  return n;
}

export function clampAnchor(tpl: { width: number; height: number }, x: number, y: number) {
  return {
    x: Math.max(0, Math.min(Math.floor(x), 32 - tpl.width)),
    y: Math.max(0, Math.min(Math.floor(y), 32 - tpl.height)),
  };
}

/** Mirrors the Stylus WallEngine cost rules: empty=1, own=1, rival=2. */
export function quotePlacement(
  wall: number[],
  tpl: { width: number; height: number; cells: number[] },
  x: number,
  y: number,
  crewId: number,
) {
  let empty = 0;
  let own = 0;
  let enemy = 0;
  for (let ty = 0; ty < tpl.height; ty++) {
    for (let tx = 0; tx < tpl.width; tx++) {
      const byte = tpl.cells[ty * tpl.width + tx];
      if (byte === 0) continue;
      const code = wall[(y + ty) * 32 + (x + tx)];
      if (code === 0) empty++;
      else if (ownerOf(code) === crewId) own++;
      else enemy++;
    }
  }
  const cost = empty * BLOCKING_COST.empty + own * BLOCKING_COST.own + enemy * BLOCKING_COST.enemy;
  return { cost, empty, own, enemy, cells: empty + own + enemy };
}

/** Returns a new wall array with the template applied (anchor must already be clamped). */
export function applyPlacement(
  wall: number[],
  tpl: { width: number; height: number; cells: number[] },
  x: number,
  y: number,
  crewId: number,
) {
  const next = wall.slice();
  for (let ty = 0; ty < tpl.height; ty++) {
    for (let tx = 0; tx < tpl.width; tx++) {
      const byte = tpl.cells[ty * tpl.width + tx];
      if (byte === 0) continue;
      next[(y + ty) * 32 + (x + tx)] = crewId * 16 + (byte - 1);
    }
  }
  return next;
}

/** Control shares on one wall, largest first; ties break by smaller crew id (matches contract). */
export function controlShares(wall: number[]): { crewId: number; cells: number }[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < wall.length; i++) {
    const code = wall[i];
    if (code === 0) continue;
    const owner = ownerOf(code);
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([crewId, cells]) => ({ crewId, cells }))
    .sort((a, b) => b.cells - a.cells || a.crewId - b.crewId);
}

export function topCrew(wall: number[]): number {
  const shares = controlShares(wall);
  return shares.length > 0 ? shares[0].crewId : 0;
}

export function crewCityTotals(walls: number[][]) {
  const totals = new Map<number, { cells: number; districts: number }>();
  for (const wall of walls) {
    const shares = controlShares(wall);
    for (const { crewId, cells } of shares) {
      const entry = totals.get(crewId) ?? { cells: 0, districts: 0 };
      entry.cells += cells;
      totals.set(crewId, entry);
    }
    if (shares.length > 0) {
      const leader = shares[0];
      const entry = totals.get(leader.crewId) ?? { cells: 0, districts: 0 };
      entry.districts += 1;
      totals.set(leader.crewId, entry);
    }
  }
  return totals;
}

export function seasonActive(state: { seasonEndsAt: number }, now = Date.now()): boolean {
  return now < state.seasonEndsAt;
}

export function formatUsdg(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return `${sign}${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDG`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return "Season ended";
  const totalSeconds = Math.floor(ms / 1000);
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (d > 0) return `${d}d ${h.toString().padStart(2, "0")}h ${m.toString().padStart(2, "0")}m`;
  if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m ${s.toString().padStart(2, "0")}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
