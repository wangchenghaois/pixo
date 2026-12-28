"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { useGame } from "@/components/GameProvider";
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
  topCrew,
} from "@/lib/game";

export default function PlayPage() {
  const { state, now, activeCrew, spray, setRivalActivity } = useGame();

  const [wallId, setWallId] = useState(0);
  const [templateId, setTemplateId] = useState(1);
  const [anchor, setAnchor] = useState({ x: 13, y: 13 });
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const district = DISTRICTS[wallId];
  const template = TEMPLATE_BY_ID[templateId] ?? TEMPLATES[0];
  const wall = state.walls[wallId];
  const pos = clampAnchor(template, anchor.x, anchor.y);
  const quote = useMemo(
    () => quotePlacement(wall, template, pos.x, pos.y, activeCrew.id),
    [wall, template, pos.x, pos.y, activeCrew.id],
  );
  const shares = useMemo(() => controlShares(wall), [wall]);
  const leaderCrew = state.crews.find((c) => c.id === topCrew(wall));
  const pool = state.pools[wallId] ?? 0;
  const seasonOver = now >= state.seasonEndsAt;
  const countdown = formatCountdown(state.seasonEndsAt - now);

  const selectTemplate = (id: number) => {
    const next = TEMPLATE_BY_ID[id];
    if (!next) return;
    setTemplateId(id);
    setAnchor(clampAnchor(next, anchor.x, anchor.y));
    setError(null);
  };

  const selectDistrict = (id: number) => {
    setWallId(id);
    setError(null);
    setReceipt(null);
  };

  const nudge = (dx: number, dy: number) => {
    setAnchor(clampAnchor(template, pos.x + dx, pos.y + dy));
    setError(null);
  };

  const centre = () => {
    setAnchor({
      x: Math.floor((32 - template.width) / 2),
      y: Math.floor((32 - template.height) / 2),
    });
    setError(null);
  };

  const handleWallClick = (cell: { x: number; y: number }) => {
    setAnchor(
      clampAnchor(
        template,
        cell.x - Math.floor((template.width - 1) / 2),
        cell.y - Math.floor((template.height - 1) / 2),
      ),
    );
    setError(null);
  };

  const handleSpray = () => {
    const res = spray({ wallId, templateId, x: pos.x, y: pos.y });
    if (res.ok) {
      const royaltyText =
        res.value.royalty > 0 ? ` · −${res.value.royalty.toFixed(2)} USDG royalty` : " · no royalty";
      setReceipt(
        `Sprayed ${template.name} on ${district.name}: −${res.value.quote.cost} paint${royaltyText} · +${res.value.quote.cells} crew score.`,
      );
      setError(null);
    } else {
      setError(res.error);
      setReceipt(null);
    }
  };

  const ghost = {
    template,
    x: pos.x,
    y: pos.y,
    crewId: activeCrew.id,
    crewColor: activeCrew.color,
  };

  return (
    <div className="wrap play-page">
      <div className="page-head">
        <div>
          <p className="section-kicker">The wall</p>
          <h1>Choose a district. Leave a mark.</h1>
        </div>
        <div className="page-head-side">
          <span className="countdown-pill">
            <span className="pulse" aria-hidden="true" />
            Season {state.seasonId} · {seasonOver ? "ended" : countdown}
          </span>
          <button
            type="button"
            className={`toggle-btn ${state.rivalActivity ? "is-on" : ""}`}
            onClick={() => setRivalActivity(!state.rivalActivity)}
            aria-pressed={state.rivalActivity}
          >
            Demo rivals: {state.rivalActivity ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      <div className="play-layout">
        <section className="play-main" aria-label="District wall and stencils">
          <div className="district-tabs" role="tablist" aria-label="Districts">
            {DISTRICTS.map((d) => {
              const lead = state.crews.find((c) => c.id === topCrew(state.walls[d.id]));
              return (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={wallId === d.id}
                  className={`district-tab ${wallId === d.id ? "is-active" : ""}`}
                  onClick={() => selectDistrict(d.id)}
                >
                  <span className="district-tab-name">
                    {lead && <span className="crew-dot" style={{ backgroundColor: lead.color }} />}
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
                    <span className="crew-dot" style={{ backgroundColor: leaderCrew.color }} />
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
                  <span className="leader-chip">Blank wall</span>
                )}
                <span className="mono wall-coords">
                  {hover ? `cursor ${String(hover.x).padStart(2, "0")},${String(hover.y).padStart(2, "0")}` : "tap wall to position"}
                </span>
              </div>
            </div>

            <div className="wall-frame">
              <WallCanvas
                wall={wall}
                ghost={ghost}
                onHoverCell={setHover}
                onClickCell={handleWallClick}
                label={`${district.name} district wall. Click to position the stencil.`}
              />
            </div>

            <div className="strip-head">
              <div>
                <span className="mini-tag">Stencils</span>
                <h3>Pick your tag</h3>
              </div>
              <span className="mono strip-hint">Click the wall to move · then hit Spray</span>
            </div>
            <div className="template-strip" role="listbox" aria-label="Stencil templates">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={templateId === t.id}
                  className={`tpl-btn ${templateId === t.id ? "is-active" : ""}`}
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

        <aside className="play-side" aria-label="Spray controls and feed">
          <div className="spray-panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Spray ticket</span>
                <h3>{template.name}</h3>
              </div>
              <span className="crew-chip crew-chip-sm">
                <span className="crew-dot" style={{ backgroundColor: activeCrew.color }} />
                {activeCrew.name}
              </span>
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
                <button type="button" className="nudge-btn nudge-btn-wide" onClick={centre}>
                  Centre
                </button>
              </div>
            </div>

            <dl className="quote-list">
              <div>
                <dt>Blank cells × 1</dt>
                <dd className="mono">{quote.empty}</dd>
              </div>
              <div>
                <dt>Your crew&apos;s cells × 1</dt>
                <dd className="mono">{quote.own}</dd>
              </div>
              <div>
                <dt>Rival cells × 2</dt>
                <dd className="mono">{quote.enemy}</dd>
              </div>
              <div className="quote-total">
                <dt>Paint total</dt>
                <dd className="mono">{quote.cost}</dd>
              </div>
              <div>
                <dt>Stencil royalty (USDG)</dt>
                <dd className="mono">{template.royalty > 0 ? template.royalty.toFixed(2) : "Free"}</dd>
              </div>
            </dl>

            <button
              type="button"
              className="btn btn-primary btn-block spray-btn"
              onClick={handleSpray}
              disabled={seasonOver}
            >
              {seasonOver ? "Season ended" : `Spray ${template.name} on ${district.name}`}
              <span aria-hidden="true">✦</span>
            </button>

            {receipt && (
              <p className="feedback feedback-ok" role="status">
                {receipt}
              </p>
            )}
            {error && (
              <p className="feedback feedback-err" role="alert">
                {error}{" "}
                <Link prefetch={false} href="/rewards" className="inline-link">
                  Open wallet →
                </Link>
              </p>
            )}

            <div className="balance-row">
              <div>
                <span className="mini-tag">Your paint</span>
                <strong className="mono">{formatNumber(state.paint)}</strong>
              </div>
              <div>
                <span className="mini-tag">Your USDG</span>
                <strong className="mono">{state.usdg.toFixed(2)}</strong>
              </div>
              <Link prefetch={false} href="/rewards" className="inline-link">
                Top up →
              </Link>
            </div>
          </div>

          <div className="panel share-panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Control of {district.name}</span>
                <h3>Who owns this wall?</h3>
              </div>
              <span className="pool-chip mono">{formatUsdg(pool)} pool</span>
            </div>
            <ul className="share-list">
              {shares.length === 0 && <li className="empty-note">No paint yet. Claim this wall for your crew.</li>}
              {shares.map((s) => {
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
                    <div className="share-bar">
                      <i style={{ width: `${Math.max(1.5, pct)}%`, background: crew.color }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="panel-note">
              The leader at season end wins the district pool. Winning crew members split it pro-rata by season
              contribution.
            </p>
          </div>

          <div className="panel feed-panel">
            <div className="panel-head">
              <div>
                <span className="mini-tag">Live feed · local demo</span>
                <h3>Fresh paint</h3>
              </div>
              <span className="mono feed-count">{state.spraysTotal} sprays</span>
            </div>
            <ul className="feed-list">
              {state.events.slice(0, 12).map((ev) => {
                const crew = state.crews.find((c) => c.id === ev.crewId);
                const tpl = TEMPLATE_BY_ID[ev.templateId];
                const dist = DISTRICTS[ev.wallId];
                return (
                  <li key={ev.id} className={`feed-item ${ev.kind === "player" ? "is-you" : ""}`}>
                    <span className="crew-dot" style={{ backgroundColor: crew?.color ?? "#888" }} />
                    <div className="feed-main">
                      <p>
                        <strong>{crew?.name ?? "Unknown crew"}</strong> sprayed <strong>{tpl?.name ?? "a stencil"}</strong>{" "}
                        on {dist?.name ?? "a wall"}
                      </p>
                      <span className="mono feed-meta">
                        +{ev.cells} cells · {ev.cost} paint · {ev.royalty > 0 ? `${ev.royalty.toFixed(2)} USDG` : "free"} ·{" "}
                        {timeAgo(ev.ts, now)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
