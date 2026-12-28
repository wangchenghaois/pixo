"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useGame } from "./GameProvider";
import { formatNumber } from "@/lib/game";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/play", label: "Play" },
  { href: "/live", label: "Live" },
  { href: "/crews", label: "Crews" },
  { href: "/templates", label: "Stencils" },
  { href: "/rewards", label: "Wallet" },
  { href: "/screen", label: "Big screen" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { state, activeCrew } = useGame();

  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Link prefetch={false} href="/" className="brand" aria-label="PIXO home">
          <span className="brand-mark">PIXO</span>
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-sub">SP</span>
        </Link>

        <nav className="main-nav" aria-label="Primary">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link prefetch={false} key={item.href} href={item.href} className={`nav-link ${active ? "is-active" : ""}`}>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-stats">
          {pathname.startsWith("/live") ? (
            <span className="live-pill">
              <span className="pulse" aria-hidden="true" />
              Live · Sepolia
            </span>
          ) : (
            <>
              <Link prefetch={false} href="/rewards" className="mini-stat" aria-label="Paint credits">
                <span className="mini-stat-label">PAINT</span>
                <span className="mini-stat-value">{formatNumber(state.paint)}</span>
              </Link>
              <Link prefetch={false} href="/rewards" className="mini-stat" aria-label="USDG balance">
                <span className="mini-stat-label">USDG</span>
                <span className="mini-stat-value">{state.usdg.toFixed(2)}</span>
              </Link>
              <Link prefetch={false} href="/crews" className="crew-chip" aria-label={`Active crew: ${activeCrew.name}`}>
                <span className="crew-dot" style={{ backgroundColor: activeCrew.color }} />
                <span>{activeCrew.name}</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
