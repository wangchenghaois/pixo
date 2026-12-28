"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useGame } from "@/components/GameProvider";
import { WallCanvas } from "@/components/WallCanvas";
import { DISTRICTS, TEMPLATE_BY_ID } from "@/lib/data";
import {
  controlShares,
  formatCountdown,
  formatNumber,
  formatUsdg,
  timeAgo,
  topCrew,
} from "@/lib/game";

export default function ScreenPage() {
  const { state, now, activeCrew } = useGame();
  const [wallId, setWallId] = useState(0);
  const [auto, setAuto] = useState(true);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => {
      setWallId((prev) => (prev + 1) % 8);
    }, 12_000);
    return () => window.clearInterval(id);
  }, [auto]);

  const district = DISTRICTS[wallId];
  const wall = state.walls[wallId];
  const shares = useMemo(() => controlShares(wall), [wall]);
  const leader = state.crews.find((c) => c.id === topCrew(wall));
  const pool = state.pools[wallId] ?? 0;
  const painted = wall.reduce((n, c) => (c !== 0 ? n + 1 : n), 0);
  const countdown = formatCountdown(state.seasonEndsAt - now);

  return (
    <div className="screen-page">
      <div className="wrap screen-wrap">
        <div className="screen-top">
          <div className="screen-brand">
            <span className="brand-mark">PIXO</span>
            <span className="screen-brand-sub mono">BIG SCREEN · SÃO PAULO</span>
          </div>
          <div className="screen-top-right">
            <span className="countdown-pill">
              <span className="pulse" aria-hidden="true" />
              Season {state.seasonId} · {countdown}
            </span>
            <button
              type="button"
              className={`toggle-btn ${auto ? "is-on" : ""}`}
              onClick={() => setAuto((v) => !v)}
              aria-pressed={auto}
            >
              Auto-rotate: {auto ? "ON" : "OFF"}
            </button>
            <Link prefetch={false} href="/play" className="btn btn-secondary btn-sm">
              Back to play
            </Link>
          </div>
        </div>

        <div className="screen-districts" role="tablist" aria-label="Districts">
          {DISTRICTS.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={wallId === d.id}
              className={`screen-district ${wallId === d.id ? "is-active" : ""}`}
              onClick={() => {
                setWallId(d.id);
                setAuto(false);
              }}
            >
              <span className="mono">{String(d.id + 1).padStart(2, "0")}</span>
              {d.name}
            </button>
          ))}
        </div>

        <div className="screen-grid">
          <section className="screen-wall-card" aria-label={`${district.name} wall`}>
            <div className="screen-wall-head">
              <div>
                <span className="mini-tag">
                  {district.zone} · {formatNumber(painted)} / 1,024 cells painted
                </span>
                <h1>
                  {district.name} <span>{district.tagline}</span>
                </h1>
              </div>
              {leader ? (
                <span className="leader-chip leader-chip-lg">
                  <span className="crew-dot" style={{ backgroundColor: leader.color }} />
                  <span>
                    <strong>{leader.name}</strong> leads
                  </span>
                </span>
              ) : (
                <span className="leader-chip leader-chip-lg">Blank wall</span>
              )}
            </div>
            <div className="screen-wall-frame">
              <WallCanvas wall={wall} label={`${district.name} wall, big screen view`} />
            </div>
          </section>

          <aside className="screen-side">
            <div className="screen-card screen-pool-card">
              <span className="mini-tag">District prize pool</span>
              <strong className="screen-pool-amount">{formatUsdg(pool)}</strong>
              <p className="mono">Sponsored in USDG · winner takes the wall, members split the pool</p>
            </div>

            <div className="screen-card">
              <div className="screen-card-head">
                <span className="mini-tag">Control of {district.name}</span>
                <span className="mono">{formatNumber(painted)} cells</span>
              </div>
              <ul className="screen-shares">
                {shares.length === 0 && <li className="empty-note">Blank wall — first crew to spray takes the lead.</li>}
                {shares.slice(0, 5).map((s) => {
                  const crew = state.crews.find((c) => c.id === s.crewId);
                  if (!crew) return null;
                  const pct = (s.cells / 1024) * 100;
                  return (
                    <li key={s.crewId}>
                      <div className="share-line">
                        <span className="share-name">
                          <span className="crew-dot" style={{ backgroundColor: crew.color }} />
                          {crew.name}
                        </span>
                        <span className="mono">
                          {s.cells} · {pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="share-bar share-bar-lg">
                        <i style={{ width: `${Math.max(1.5, pct)}%`, background: crew.color }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="screen-card">
              <div className="screen-card-head">
                <span className="mini-tag">Scan &amp; spray</span>
                <span className="mono">{activeCrew.name} is live</span>
              </div>
              <p className="screen-join">
                Open <code>{origin ? `${origin}/play` : "/play"}</code> on your phone to join a crew and spray this wall.
              </p>
              <div className="screen-ticker">
                {state.events.slice(0, 3).map((ev) => {
                  const crew = state.crews.find((c) => c.id === ev.crewId);
                  const tpl = TEMPLATE_BY_ID[ev.templateId];
                  return (
                    <span key={ev.id} className="ticker-item mono">
                      <i style={{ background: crew?.color ?? "#888" }} />
                      {crew?.name ?? "Crew"} · {tpl?.name ?? "Stencil"} · {timeAgo(ev.ts, now)}
                    </span>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
