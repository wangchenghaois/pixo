"use client";

import Link from "next/link";
import { useMemo } from "react";

import { useGame } from "@/components/GameProvider";
import { TemplateGlyph } from "@/components/TemplateGlyph";
import { WallCanvas } from "@/components/WallCanvas";
import {
  ARBITRUM_ONE_CHAIN_ID,
  DISTRICTS,
  TEMPLATES,
  USDG_ARBITRUM_ONE,
} from "@/lib/data";
import {
  cellsPainted,
  controlShares,
  crewCityTotals,
  formatCountdown,
  formatNumber,
  formatUsdg,
  topCrew,
} from "@/lib/game";

const STEPS = [
  {
    n: "01",
    title: "Join a crew",
    copy: "Pick a side or start your own. Every spray adds to your crew's season score — and to your slice of the pool.",
  },
  {
    n: "02",
    title: "Pick a stencil",
    copy: "Ten official templates, from the free Estrela to the 5×5 Cruz. Paid stencils pay their creator in USDG on every use.",
  },
  {
    n: "03",
    title: "Spray and cover",
    copy: "Blank cells cost 1 paint, your own cells cost 1, a rival's cell costs 2. Cover more ground to flip a district.",
  },
  {
    n: "04",
    title: "Win the district",
    copy: "When the season ends, the crew holding the most cells splits that district's sponsored USDG pool, pro-rata by contribution.",
  },
];

export default function LandingPage() {
  const { state, now, activeCrew } = useGame();

  const featuredWall = state.walls[0];
  const featuredShares = useMemo(() => controlShares(featuredWall), [featuredWall]);
  const featuredLeader = featuredShares[0];
  const leaderCrew = state.crews.find((c) => c.id === featuredLeader?.crewId);
  const cityTotals = useMemo(() => crewCityTotals(state.walls), [state.walls]);

  const rankedCrews = useMemo(() => {
    return state.crews
      .map((crew) => {
        const totals = cityTotals.get(crew.id) ?? { cells: 0, districts: 0 };
        return { crew, cells: totals.cells, districts: totals.districts };
      })
      .sort((a, b) => b.cells - a.cells || a.crew.id - b.crew.id);
  }, [state.crews, cityTotals]);

  const maxCrewCells = Math.max(1, ...rankedCrews.map((r) => r.cells));
  const totalCells = rankedCrews.reduce((sum, r) => sum + r.cells, 0);
  const countdown = formatCountdown(state.seasonEndsAt - now);
  const myCrewStats = cityTotals.get(activeCrew.id) ?? { cells: 0, districts: 0 };
  const freeTemplate = TEMPLATES[0];
  const paidTemplate = TEMPLATES[5];

  const districtLeaders = useMemo(
    () =>
      DISTRICTS.map((district) => {
        const wall = state.walls[district.id];
        const leaderId = topCrew(wall);
        const crew = state.crews.find((c) => c.id === leaderId);
        const shares = controlShares(wall);
        const pct = shares.length > 0 && shares[0].cells > 0 ? shares[0].cells / 1024 : 0;
        return { district, crew, cells: shares[0]?.cells ?? 0, pct, painted: cellsPainted(wall) };
      }),
    [state.walls, state.crews],
  );

  return (
    <div className="landing">
      {/* ---------------------------------------------------------------- Hero */}
      <section className="hero" data-enter>
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="pulse" aria-hidden="true" />
              Arbitrum Open House · São Paulo Buildathon
            </p>
            <h1>
              Paint the city.
              <span className="accent">Own the block.</span>
            </h1>
            <p className="hero-lede">
              PIXO turns São Paulo&apos;s walls into a crew turf war. Spray on-chain stencils, cover your rivals
              cell by cell, and hold your district until the season ends — settled in USDG on Arbitrum.
            </p>
            <div className="hero-actions">
              <Link prefetch={false} href="/live" className="btn btn-primary">
                Spray on live wall
                <span aria-hidden="true">→</span>
              </Link>
              <Link prefetch={false} href="/play" className="btn btn-secondary">
                Try local demo
              </Link>
            </div>
            <dl className="hero-facts">
              <div className="fact">
                <dt>Districts</dt>
                <dd>08</dd>
              </div>
              <div className="fact">
                <dt>Wall grid</dt>
                <dd>32×32</dd>
              </div>
              <div className="fact">
                <dt>Engine</dt>
                <dd>Stylus</dd>
              </div>
              <div className="fact">
                <dt>Settlement</dt>
                <dd>USDG</dd>
              </div>
            </dl>
          </div>

          <div className="hero-stage" aria-label="Live demo wall preview">
            <div className="hero-wall-card">
              <div className="wall-card-head">
                <div>
                  <span className="mini-tag">Demo board · live in your browser</span>
                  <h2 className="hero-wall-title">
                    Sé <span>{DISTRICTS[0].tagline}</span>
                  </h2>
                </div>
                <span className="badge badge-live">Season {state.seasonId}</span>
              </div>
              <div className="wall-frame">
                <WallCanvas wall={featuredWall} label="Preview of the Sé district wall" />
              </div>
              <div className="wall-card-foot">
                <span className="mono">{formatNumber(cellsPainted(featuredWall))} / 1,024 cells painted</span>
                <span className="mono">{countdown} left</span>
              </div>
            </div>

            <div className="float-card float-card-a">
              <span className="mini-tag">Your crew</span>
              <div className="float-crew">
                <span className="crew-dot" style={{ backgroundColor: activeCrew.color }} />
                <strong>{activeCrew.name}</strong>
              </div>
              <p className="mono float-meta">
                {formatNumber(myCrewStats.cells)} cells · {myCrewStats.districts}{" "}
                {myCrewStats.districts === 1 ? "district" : "districts"}
              </p>
            </div>

            <div className="float-card float-card-b">
              <span className="mini-tag">Season pools</span>
              <strong className="float-amount">{formatUsdg(state.sponsoredTotal)}</strong>
              <p className="mono float-meta">sponsored across districts</p>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ How it works */}
      <section className="section" id="how">
        <div className="wrap">
          <div className="section-head">
            <div>
              <p className="section-kicker">How PIXO works</p>
              <h2>A turf war in four moves.</h2>
            </div>
            <p className="section-desc">
              Easy to learn on a phone, deep enough for a crew to coordinate around. Every rule is enforced by the
              contracts — not by a server admin.
            </p>
          </div>

          <div className="steps">
            {STEPS.map((step, index) => (
              <article key={step.n} className="step-card">
                <div className="step-top">
                  <span className="step-n">{step.n}</span>
                  {index === 0 && (
                    <span className="step-dots" aria-hidden="true">
                      <i style={{ background: "#ffd400" }} />
                      <i style={{ background: "#ff3b30" }} />
                      <i style={{ background: "#34c759" }} />
                      <i style={{ background: "#38a3ff" }} />
                    </span>
                  )}
                  {index === 1 && (
                    <span className="step-glyphs" aria-hidden="true">
                      <TemplateGlyph template={freeTemplate} size={48} />
                      <TemplateGlyph template={paidTemplate} size={48} />
                    </span>
                  )}
                  {index === 2 && (
                    <span className="step-costs mono" aria-hidden="true">
                      <i>blank 1</i>
                      <i>own 1</i>
                      <i>rival 2</i>
                    </span>
                  )}
                  {index === 3 && (
                    <span className="step-pool" aria-hidden="true">
                      <i style={{ width: "72%" }} />
                    </span>
                  )}
                </div>
                <h3>{step.title}</h3>
                <p>{step.copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- Rails */}
      <section className="section" id="rails">
        <div className="wrap">
          <div className="section-head">
            <div>
              <p className="section-kicker">Under the paint</p>
              <h2>Street game. Serious rails.</h2>
            </div>
            <p className="section-desc">
              PIXO is built like infrastructure: a Rust wall engine on Stylus, Solidity game logic, and real USDG
              flows on Arbitrum One.
            </p>
          </div>

          <div className="rails-grid">
            <article className="rail-card rail-card-code">
              <div className="rail-card-head">
                <span className="rail-label">Stylus · Rust</span>
                <span className="badge">WallEngine</span>
              </div>
              <h3>The wall lives in a compact Rust engine.</h3>
              <p>
                Each 32×32 wall is 1,024 cells. One cell packs a 12-bit crew id and a 4-bit colour into 16 bits; 16
                cells fit inside one <code>uint256</code>. Pricing, covering, control shares and full SVG art render
                on-chain — compute-heavy work that Stylus handles cleanly.
              </p>
              <pre className="code-card" aria-label="Wall cell packing example">
                <code>
                  <span className="c-dim">{"// WallEngine — Stylus (Rust)"}</span>
                  {"\n"}
                  <span className="c-key">let</span> cell: <span className="c-type">u16</span> ={" "}
                  <span className="c-fn">(crew_id &lt;&lt; 4) | color_index</span>;{"\n"}
                  <span className="c-dim">{"// 16 cells → one uint256 · 32×32 wall → 64 words"}</span>
                  {"\n"}
                  <span className="c-key">let</span> cost = empty * <span className="c-num">1</span> + own *{" "}
                  <span className="c-num">1</span> + enemy * <span className="c-num">2</span>;{"\n"}
                  <span className="c-key">fn</span> <span className="c-fn">render_svg</span>(wall_id) -&gt;{" "}
                  <span className="c-type">String</span> {"// art, straight from state"}
                </code>
              </pre>
              <div className="rail-tags">
                <span className="chip mono">8 walls × 64 words</span>
                <span className="chip mono">on-chain SVG</span>
                <span className="chip mono">Foundry + Rust tests</span>
              </div>
            </article>

            <div className="rails-side">
              <article className="rail-card">
                <div className="rail-card-head">
                  <span className="rail-label">Paxos USDG · Arbitrum One</span>
                  <span className="usdg-mark" aria-hidden="true">
                    $
                  </span>
                </div>
                <h3>The paint, the royalty and the prize.</h3>
                <p>
                  Buy paint packs, pay stencil royalties and fund district prize pools in USDG. Winning crew members
                  claim their share with pull payments — a broken wallet can never block the payout loop.
                </p>
                <div className="addr-row">
                  <span className="addr-label mono">USDG · ARBITRUM ONE</span>
                  <code className="addr">{USDG_ARBITRUM_ONE}</code>
                </div>
              </article>

              <article className="rail-card">
                <div className="rail-card-head">
                  <span className="rail-label">Live on Arbitrum Sepolia · One next</span>
                  <span className="arb-mark" aria-hidden="true">
                    ◆
                  </span>
                </div>
                <h3>Low fees make small tags possible.</h3>
                <p>
                  Sprays are priced in paint credits, not gas auctions. The full stack is live on Arbitrum Sepolia
                  right now (chain 421614) and built for Arbitrum One. All 7 contracts are Sourcify-verified, and
                  crews, stencils and seasons are plain on-chain state.
                </p>
                <div className="rail-tags">
                  <span className="chip mono">Live on Sepolia</span>
                  <span className="chip mono">7 contracts verified</span>
                  <span className="chip mono">Open source</span>
                </div>
              </article>
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- City */}
      <section className="section" id="city">
        <div className="wrap">
          <div className="section-head">
            <div>
              <p className="section-kicker">The board</p>
              <h2>Eight districts. One city.</h2>
            </div>
            <p className="section-desc">
              From Sé to Vila Madalena, every district is a wall to take. This is the local demo board — open Play
              to leave your own mark.
            </p>
          </div>

          <div className="city-grid">
            <div className="district-board">
              {districtLeaders.map(({ district, crew, cells, pct, painted }) => (
                <div key={district.id} className="district-row">
                  <div className="district-row-main">
                    <span className="district-num mono">{String(district.id + 1).padStart(2, "0")}</span>
                    <div>
                      <strong>{district.name}</strong>
                      <span className="district-tag">{district.tagline}</span>
                    </div>
                  </div>
                  <div className="district-row-leader">
                    {crew ? (
                      <>
                        <span className="crew-dot" style={{ backgroundColor: crew.color }} />
                        <span>{crew.name}</span>
                        <span className="mono district-pct">{Math.round(pct * 100)}%</span>
                      </>
                    ) : (
                      <span className="mono">Blank wall</span>
                    )}
                  </div>
                  <div className="district-bar" aria-hidden="true">
                    <i style={{ width: `${Math.min(100, Math.round(pct * 100))}%`, background: crew?.color ?? "#555" }} />
                    <span className="mono">{painted}/1024</span>
                  </div>
                </div>
              ))}
            </div>

            <aside className="standings-card">
              <div className="standings-head">
                <div>
                  <span className="mini-tag">Season {state.seasonId} · local demo</span>
                  <h3>City standings</h3>
                </div>
                <span className="mono standings-total">{formatNumber(totalCells)} cells</span>
              </div>
              <ol className="standings-list">
                {rankedCrews.map((row, index) => (
                  <li key={row.crew.id} className={row.crew.id === activeCrew.id ? "is-you" : ""}>
                    <span className="rank mono">{index + 1}</span>
                    <span className="crew-dot" style={{ backgroundColor: row.crew.color }} />
                    <div className="standing-main">
                      <div className="standing-line">
                        <strong>{row.crew.name}</strong>
                        <span className="mono">{formatNumber(row.cells)}</span>
                      </div>
                      <div className="standing-bar">
                        <i
                          style={{
                            width: `${Math.max(3, Math.round((row.cells / maxCrewCells) * 100))}%`,
                            background: row.crew.color,
                          }}
                        />
                      </div>
                      <span className="mono standing-meta">
                        {row.districts} {row.districts === 1 ? "district" : "districts"}
                        {row.crew.id === activeCrew.id ? " · your crew" : row.crew.demoRival ? " · demo rival" : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="standings-note">
                Local prototype: rival crews are simulated in your browser. No real users, funds or transactions are
                involved on this page.
              </p>
              <Link prefetch={false} href="/play" className="btn btn-primary btn-block">
                Open the wall
                <span aria-hidden="true">→</span>
              </Link>
            </aside>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- CTA */}
      <section className="section cta-section" id="start">
        <div className="wrap">
          <div className="cta-band">
            <div>
              <p className="section-kicker cta-kicker">Season {state.seasonId} is open</p>
              <h2>
                The walls are blank.
                <br />
                Claim yours.
              </h2>
              <p className="cta-copy">
                Join {activeCrew.name}, grab a stencil and put your name on São Paulo. Free daily paint is waiting.
              </p>
            </div>
            <div className="cta-actions">
              <Link prefetch={false} href="/live" className="btn btn-dark">
                Spray on live wall
                <span aria-hidden="true">→</span>
              </Link>
              <Link prefetch={false} href="/play" className="btn btn-outline-dark">
                Try local demo
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
