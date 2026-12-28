import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { GameProvider } from "@/components/GameProvider";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "PIXO — Paint the city. Own the block.",
  description:
    "PIXO is a São Paulo street-art turf-war game on Arbitrum. Crews spray Stylus-powered on-chain stencils, cover rivals and fight for district control — settled in Paxos USDG.",
  applicationName: "PIXO",
  keywords: ["PIXO", "Arbitrum", "Stylus", "USDG", "Sao Paulo", "on-chain game", "hackathon"],
  openGraph: {
    title: "PIXO — Paint the city. Own the block.",
    description:
      "A São Paulo street-art turf-war game on Arbitrum. Spray stencils, cover rivals, control districts. Built with Stylus and settled in USDG.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d0c0a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <GameProvider>
          <SiteHeader />
          <main id="main">{children}</main>
          <SiteFooter />
        </GameProvider>
      </body>
    </html>
  );
}
