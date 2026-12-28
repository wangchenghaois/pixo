"use client";

import Link from "next/link";

import { useGame } from "@/components/GameProvider";
import { TemplateGlyph } from "@/components/TemplateGlyph";
import { TEMPLATES } from "@/lib/data";
import { formatNumber } from "@/lib/game";

export default function TemplatesPage() {
  const { state } = useGame();
  const paidCount = TEMPLATES.filter((t) => t.royalty > 0).length;

  return (
    <div className="wrap page-shell">
      <div className="page-head">
        <div>
          <p className="section-kicker">Stencils</p>
          <h1>Ten ways to make a mark.</h1>
          <p className="page-lede">
            Every stencil is a piece of on-chain data: width, height and one byte per cell. Five are free forever;{" "}
            {paidCount} pay their creator a 0.25 USDG royalty on every spray.
          </p>
        </div>
        <div className="page-head-side">
          <Link prefetch={false} href="/play" className="btn btn-primary">
            Use a stencil
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>

      <div className="template-grid">
        {TEMPLATES.map((t) => {
          const uses = state.templateUses[t.id] ?? 0;
          return (
            <article key={t.id} className="template-card">
              <div className="template-visual">
                <span className="template-id mono">#{String(t.id).padStart(2, "0")}</span>
                <TemplateGlyph template={t} size={148} />
                <span className="template-size mono">
                  {t.width} × {t.height}
                </span>
              </div>
              <div className="template-body">
                <div className="template-title-row">
                  <div>
                    <h2>{t.name}</h2>
                    <span className="mini-tag mono">{t.glyph}</span>
                  </div>
                  <span className={`badge ${t.royalty > 0 ? "badge-paid" : "badge-free"}`}>
                    {t.royalty > 0 ? `${t.royalty.toFixed(2)} USDG` : "Free"}
                  </span>
                </div>
                <p>{t.blurb}</p>
                <dl className="template-stats">
                  <div>
                    <dt>Cells</dt>
                    <dd className="mono">{t.cells.filter((c) => c !== 0).length}</dd>
                  </div>
                  <div>
                    <dt>Uses this season</dt>
                    <dd className="mono">{formatNumber(uses)}</dd>
                  </div>
                  <div>
                    <dt>Creator earns</dt>
                    <dd className="mono">{t.royalty > 0 ? `${t.royalty.toFixed(2)} USDG / use` : "—"}</dd>
                  </div>
                </dl>
              </div>
            </article>
          );
        })}
      </div>

      <section className="panel template-footnote">
        <div>
          <span className="mini-tag">On-chain</span>
          <h3>Stencils are ERC-721 templates with pull-claim royalties.</h3>
          <p className="panel-note">
            On Arbitrum the <code>TemplateRegistry</code> stores each stencil&apos;s bytes and royalty. When a paid
            stencil is used, the royalty moves into the creator&apos;s claimable USDG balance; the creator withdraws
            whenever they want. Official stencils are pre-approved, community submissions start in review.
          </p>
        </div>
        <Link prefetch={false} href="/rewards" className="btn btn-secondary">
          See USDG flows
          <span aria-hidden="true">→</span>
        </Link>
      </section>
    </div>
  );
}
