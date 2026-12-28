"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { useGame } from "@/components/GameProvider";
import { crewCityTotals, formatNumber } from "@/lib/game";

export default function CrewsPage() {
  const { state, activeCrew, setActiveCrew, createCrew } = useGame();
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const totals = useMemo(() => crewCityTotals(state.walls), [state.walls]);

  const rows = useMemo(
    () =>
      state.crews
        .map((crew) => {
          const t = totals.get(crew.id) ?? { cells: 0, districts: 0 };
          return {
            crew,
            cells: t.cells,
            districts: t.districts,
            seasonScore: state.crewScore[crew.id] ?? 0,
          };
        })
        .sort((a, b) => b.cells - a.cells || a.crew.id - b.crew.id),
    [state.crews, state.crewScore, totals],
  );

  const handleSwitch = (crewId: number, crewName: string) => {
    const res = setActiveCrew(crewId);
    if (res.ok) {
      setFeedback({ kind: "ok", text: `You are now spraying for ${crewName}.` });
    } else {
      setFeedback({ kind: "err", text: res.error });
    }
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const res = createCrew(name);
    if (res.ok) {
      const created = name.trim().replace(/\s+/g, " ");
      setFeedback({ kind: "ok", text: `${created} created. You are now its captain — go spray.` });
      setName("");
    } else {
      setFeedback({ kind: "err", text: res.error });
    }
  };

  return (
    <div className="wrap page-shell">
      <div className="page-head">
        <div>
          <p className="section-kicker">Crews</p>
          <h1>Your crew is your score.</h1>
          <p className="page-lede">
            Crews hold districts, pool season contributions and split sponsored USDG prizes. Switch crews to see
            how the board changes, or start your own.
          </p>
        </div>
        <div className="page-head-side">
          <span className="countdown-pill">
            <span className="crew-dot" style={{ backgroundColor: activeCrew.color }} />
            Spraying as {activeCrew.name}
          </span>
        </div>
      </div>

      <div className="crews-layout">
        <section className="crews-list" aria-label="Crews">
          {rows.map((row, index) => {
            const isActive = row.crew.id === activeCrew.id;
            return (
              <article key={row.crew.id} className={`crew-card ${isActive ? "is-active" : ""}`}>
                <div className="crew-card-stripe" style={{ background: row.crew.color }} />
                <div className="crew-card-body">
                  <div className="crew-card-head">
                    <div>
                      <span className="mini-tag mono">
                        Crew #{String(row.crew.id).padStart(2, "0")} · rank {index + 1}
                      </span>
                      <h2>{row.crew.name}</h2>
                    </div>
                    <span className={`badge ${isActive ? "badge-live" : ""}`}>
                      {isActive ? "Your crew" : row.crew.demoRival ? "Demo rival" : "New crew"}
                    </span>
                  </div>

                  <dl className="crew-stats">
                    <div>
                      <dt>City cells</dt>
                      <dd className="mono">{formatNumber(row.cells)}</dd>
                    </div>
                    <div>
                      <dt>Districts led</dt>
                      <dd className="mono">{row.districts}</dd>
                    </div>
                    <div>
                      <dt>Season score</dt>
                      <dd className="mono">{formatNumber(row.seasonScore)}</dd>
                    </div>
                  </dl>

                  <div className="crew-card-foot">
                    <span className="mono crew-members">
                      {isActive
                        ? "You are the active painter for this crew."
                        : row.crew.demoRival
                          ? "Simulated rival crew. You can take it over and spray for it."
                          : "Created by you."}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm ${isActive ? "btn-ghost" : "btn-secondary"}`}
                      disabled={isActive}
                      onClick={() => handleSwitch(row.crew.id, row.crew.name)}
                    >
                      {isActive ? "Active" : `Spray as ${row.crew.name}`}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        <aside className="side-stack">
          <section className="panel form-panel">
            <span className="mini-tag">Start a crew</span>
            <h3>Claim your own block.</h3>
            <p className="panel-note">
              Crews get a 12-bit on-chain id. Names are 2–32 characters. A wallet belongs to one crew at a time.
            </p>
            <form onSubmit={handleCreate} className="crew-form">
              <label htmlFor="crew-name" className="field-label">
                Crew name
              </label>
              <input
                id="crew-name"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Expresso Norte"
                maxLength={32}
                autoComplete="off"
              />
              <button type="submit" className="btn btn-primary btn-block">
                Create crew
              </button>
            </form>
            {feedback && (
              <p className={`feedback ${feedback.kind === "ok" ? "feedback-ok" : "feedback-err"}`} role="status">
                {feedback.text}
              </p>
            )}
          </section>

          <section className="panel">
            <span className="mini-tag">How crews earn</span>
            <h3>Contribution is scored on-chain.</h3>
            <ol className="numbered-list">
              <li>
                <strong>Every spray scores.</strong> Each non-empty cell adds to your crew&apos;s season total and
                your personal contribution.
              </li>
              <li>
                <strong>Leaders take the pool.</strong> When the season settles, the crew with the most cells on a
                district is recorded as its champion.
              </li>
              <li>
                <strong>Members claim pro-rata.</strong> The champion crew&apos;s USDG pool is split by each
                member&apos;s share of the crew&apos;s score — pull-claimed, never pushed.
              </li>
            </ol>
            <Link prefetch={false} href="/play" className="btn btn-secondary btn-block">
              Go to the wall
              <span aria-hidden="true">→</span>
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
