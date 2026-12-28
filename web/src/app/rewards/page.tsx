"use client";

import { useMemo, useState } from "react";

import { useGame } from "@/components/GameProvider";
import {
  CREDITS_PER_USDG,
  DAILY_FAUCET,
  FAUCET_COOLDOWN_MS,
  MIN_PACK_USDG,
  formatCountdown,
  formatNumber,
  formatUsdg,
  shortAddress,
  topCrew,
} from "@/lib/game";
import {
  DEMO_INITIAL,
  DISTRICTS,
  USDG_ARBITRUM_ONE,
} from "@/lib/data";

const PACKS = [
  { usdg: 1, label: "Starter", note: "A few tags" },
  { usdg: 5, label: "Crew pack", note: "A district push" },
  { usdg: 10, label: "Bloco pack", note: "Take the wall" },
];

export default function RewardsPage() {
  const {
    state,
    now,
    activeCrew,
    claimDailyPaint,
    buyPaint,
    addTestUsdg,
    sponsorPool,
    startNextSeason,
    endSeasonNow,
    resetDemo,
  } = useGame();

  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [sponsorDistrict, setSponsorDistrict] = useState(0);
  const [sponsorAmount, setSponsorAmount] = useState("5");

  const seasonOver = now >= state.seasonEndsAt;
  const countdown = formatCountdown(state.seasonEndsAt - now);

  const nextClaimAt = state.lastFaucetAt === 0 ? 0 : state.lastFaucetAt + FAUCET_COOLDOWN_MS;
  const canClaim = nextClaimAt === 0 || now >= nextClaimAt;
  const claimWait = canClaim ? "" : formatCountdown(nextClaimAt - now);

  const projected = useMemo(() => {
    const crew = activeCrew;
    const crewScore = state.crewScore[crew.id] ?? 0;
    const myScore = state.userScore[crew.id] ?? 0;
    const rows: { district: string; pool: number; share: number; cells: number }[] = [];
    DISTRICTS.forEach((d) => {
      const pool = state.pools[d.id] ?? 0;
      if (pool <= 0 || topCrew(state.walls[d.id]) !== crew.id) return;
      const share = crewScore > 0 ? (pool * myScore) / crewScore : 0;
      rows.push({ district: d.name, pool, share, cells: myScore });
    });
    return rows;
  }, [activeCrew, state.crewScore, state.pools, state.userScore, state.walls]);

  const projectedTotal = projected.reduce((sum, r) => sum + r.share, 0);

  const onClaim = () => {
    const res = claimDailyPaint();
    if (res.ok) setFeedback({ kind: "ok", text: `Claimed ${res.value} free paint credits. Go make a mark.` });
    else setFeedback({ kind: "err", text: res.error });
  };

  const onBuy = (usdg: number) => {
    const res = buyPaint(usdg);
    if (res.ok) {
      setFeedback({ kind: "ok", text: `Bought ${formatNumber(res.value)} paint credits for ${usdg.toFixed(2)} USDG (demo).` });
    } else {
      setFeedback({ kind: "err", text: res.error });
    }
  };

  const onSponsor = (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(sponsorAmount);
    const res = sponsorPool(sponsorDistrict, amount);
    if (res.ok) {
      setFeedback({
        kind: "ok",
        text: `Sponsored ${formatUsdg(res.value)} to ${DISTRICTS[sponsorDistrict].name} for Season ${state.seasonId} (demo).`,
      });
    } else {
      setFeedback({ kind: "err", text: res.error });
    }
  };

  const onNextSeason = () => {
    const res = startNextSeason();
    if (res.ok) setFeedback({ kind: "ok", text: `Season ${res.value} started. Every wall is blank again.` });
    else setFeedback({ kind: "err", text: res.error });
  };

  return (
    <div className="wrap page-shell">
      <div className="page-head">
        <div>
          <p className="section-kicker">Wallet &amp; USDG</p>
          <h1>Paint, royalties and prizes — in USDG.</h1>
          <p className="page-lede">
            This is a local prototype wallet for the demo. On Arbitrum One, the same actions call real contracts:
            USDG buys paint packs, pays stencil royalties and funds district prize pools.
          </p>
        </div>
        <div className="page-head-side">
          <span className="countdown-pill">
            <span className="pulse" aria-hidden="true" />
            Season {state.seasonId} · {seasonOver ? "ended — settle and restart" : countdown}
          </span>
        </div>
      </div>

      {feedback && (
        <p className={`feedback feedback-banner ${feedback.kind === "ok" ? "feedback-ok" : "feedback-err"}`} role="status">
          {feedback.text}
        </p>
      )}

      <div className="rewards-grid">
        <section className="panel balance-card">
          <div className="panel-head">
            <div>
              <span className="mini-tag">Demo wallet</span>
              <h2 className="balance-title">{shortAddress(DEMO_INITIAL.wallet)}</h2>
            </div>
            <span className="badge badge-free">Local demo</span>
          </div>
          <code className="wallet-full mono">{DEMO_INITIAL.wallet}</code>
          <div className="balance-split">
            <div>
              <span className="mini-tag">Paint credits</span>
              <strong className="balance-number">{formatNumber(state.paint)}</strong>
              <span className="balance-unit mono">CREDITS</span>
            </div>
            <div>
              <span className="mini-tag">USDG balance</span>
              <strong className="balance-number">{state.usdg.toFixed(2)}</strong>
              <span className="balance-unit mono">USDG</span>
            </div>
          </div>
          <p className="panel-note">
            Demo funds only — nothing here is on-chain or has monetary value. The address shown is the Arbitrum One
            wallet from registration; no private key is used by this page.
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="mini-tag">Daily faucet</span>
              <h3>Free paint, every day.</h3>
            </div>
            <span className="badge">+{DAILY_FAUCET}</span>
          </div>
          <p className="panel-note">
            Every wallet can claim {DAILY_FAUCET} free paint credits every 24 hours. Five free stencils cost 4–13
            paint each, so the free path is enough to play and compete.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={onClaim} disabled={!canClaim}>
            {canClaim ? `Claim ${DAILY_FAUCET} paint` : `Next claim in ${claimWait}`}
          </button>
          <p className="panel-note small-note">
            {state.lastFaucetAt === 0
              ? "First claim is ready right now."
              : canClaim
                ? "Ready to claim."
                : "On-chain this is enforced by lastFaucetAt + 1 day."}
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="mini-tag">Paint packs · 1 USDG = {formatNumber(CREDITS_PER_USDG)} paint</span>
              <h3>Top up with USDG.</h3>
            </div>
            <span className="badge">Min {MIN_PACK_USDG.toFixed(1)} USDG</span>
          </div>
          <div className="pack-grid">
            {PACKS.map((pack) => (
              <button
                key={pack.usdg}
                type="button"
                className="pack-card"
                onClick={() => onBuy(pack.usdg)}
                disabled={state.usdg + 1e-9 < pack.usdg}
              >
                <span className="pack-label">{pack.label}</span>
                <strong className="pack-usdg">{pack.usdg.toFixed(2)} USDG</strong>
                <span className="pack-paint mono">+{formatNumber(pack.usdg * CREDITS_PER_USDG)} paint</span>
                <span className="pack-note">{pack.note}</span>
              </button>
            ))}
          </div>
          <div className="usdg-faucet-row">
            <div>
              <strong>Need demo USDG?</strong>
              <span className="panel-note">Add 25 test USDG to try pack purchases, royalties and sponsoring.</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => addTestUsdg(25)}>
              Add 25 test USDG
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="mini-tag">Sponsor a district</span>
              <h3>Fund the pool in USDG.</h3>
            </div>
            <span className="usdg-mark small" aria-hidden="true">
              $
            </span>
          </div>
          <p className="panel-note">
            Brands and crews can sponsor a district&apos;s prize pool during an active season. At settlement, the
            pool is reserved for the winning crew and split by contribution.
          </p>
          <form onSubmit={onSponsor} className="sponsor-form">
            <label className="field-label" htmlFor="sponsor-district">
              District
            </label>
            <select
              id="sponsor-district"
              className="text-input"
              value={sponsorDistrict}
              onChange={(e) => setSponsorDistrict(Number(e.target.value))}
            >
              {DISTRICTS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} — current pool {formatUsdg(state.pools[d.id] ?? 0)}
                </option>
              ))}
            </select>
            <label className="field-label" htmlFor="sponsor-amount">
              USDG amount
            </label>
            <div className="sponsor-amount-row">
              <input
                id="sponsor-amount"
                className="text-input"
                inputMode="decimal"
                value={sponsorAmount}
                onChange={(e) => setSponsorAmount(e.target.value)}
                placeholder="5"
              />
              <button type="submit" className="btn btn-primary" disabled={seasonOver}>
                Sponsor
              </button>
            </div>
          </form>
          <p className="panel-note small-note">
            Total sponsored this season: <strong className="mono">{formatUsdg(state.sponsoredTotal)}</strong>
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="mini-tag">Season settlement</span>
              <h3>Your projected prize.</h3>
            </div>
            <span className="badge badge-live">Season {state.seasonId}</span>
          </div>
          {projected.length > 0 ? (
            <>
              <p className="panel-note">
                If the season ended right now, <strong>{activeCrew.name}</strong> would win{" "}
                {projected.length === 1 ? "this district" : `${projected.length} districts`}. Your share:
              </p>
              <ul className="prize-list">
                {projected.map((row) => (
                  <li key={row.district}>
                    <span>{row.district}</span>
                    <span className="mono">{formatUsdg(row.share)}</span>
                  </li>
                ))}
              </ul>
              <div className="prize-total">
                <span>Your projected total</span>
                <strong className="mono">{formatUsdg(projectedTotal)}</strong>
              </div>
            </>
          ) : (
            <p className="panel-note">
              Your crew does not lead any funded district yet. Spray more cells than the current leader on a district
              with a pool, then check back.
            </p>
          )}
          <div className="season-actions">
            {seasonOver ? (
              <button type="button" className="btn btn-primary btn-block" onClick={onNextSeason}>
                Start Season {state.seasonId + 1} (reset walls)
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-block" onClick={endSeasonNow}>
                Jump to season end (demo)
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                resetDemo();
                setFeedback({ kind: "ok", text: "Demo reset to the seeded Genesis board." });
              }}
            >
              Reset local demo
            </button>
          </div>
          <p className="panel-note small-note">
            On-chain settlement records each district&apos;s champion crew and reserves its pool; members then claim
            individually with <code>claimPrize</code>.
          </p>
        </section>

        <section className="panel rail-flow rewards-wide">
          <span className="mini-tag">How USDG moves on Arbitrum One</span>
          <h3>Three flows. One regulated dollar.</h3>
          <div className="flow-grid">
            <div className="flow-step">
              <span className="flow-n mono">01</span>
              <h4>Buy paint</h4>
              <p>
                <code>PaintShop.buyPaint(amount)</code> pulls USDG straight to the treasury and credits
                non-transferable paint.
              </p>
            </div>
            <div className="flow-step">
              <span className="flow-n mono">02</span>
              <h4>Pay creators</h4>
              <p>
                <code>TemplateRegistry.useTemplate()</code> collects a USDG royalty into a pull-claim balance for the
                stencil creator.
              </p>
            </div>
            <div className="flow-step">
              <span className="flow-n mono">03</span>
              <h4>Win the district</h4>
              <p>
                <code>SeasonManager.sponsorPool()</code> escrows USDG. After settlement, winners claim pro-rata by
                contribution.
              </p>
            </div>
          </div>
          <div className="addr-row">
            <span className="addr-label mono">Paxos USDG · ARBITRUM ONE</span>
            <code className="addr">{USDG_ARBITRUM_ONE}</code>
          </div>
        </section>
      </div>
    </div>
  );
}
