"use client";

import type { CSSProperties } from "react";

const buttonBase: CSSProperties = {
  minHeight: 46,
  padding: "12px 18px",
  borderRadius: 12,
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
};

function resetDemoAndGoHome() {
  try {
    window.localStorage.removeItem("pixo-local-demo-v1");
  } catch {
    // Ignore storage errors; a full reload is still the best recovery.
  }
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  window.location.assign(`${basePath}/`);
}

export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#0d0c0a",
          color: "#f4efe4",
          fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
        }}
      >
        <div style={{ maxWidth: 640 }}>
          <p
            style={{
              margin: 0,
              color: "#ffd400",
              fontFamily: "ui-monospace, Consolas, monospace",
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: ".15em",
              textTransform: "uppercase",
            }}
          >
            Something hit a wall
          </p>
          <h1
            style={{
              margin: "10px 0 14px",
              fontFamily: 'Impact, Haettenschweiler, "Arial Black", sans-serif',
              fontWeight: 400,
              fontSize: "clamp(42px, 6vw, 66px)",
              lineHeight: 0.95,
              textTransform: "uppercase",
            }}
          >
            The paint didn&apos;t stick.
          </h1>
          <p style={{ margin: 0, color: "#aaa294", fontSize: 15, lineHeight: 1.55 }}>
            A client-side error stopped PIXO from loading. This is usually stale local demo data or an out-of-date
            page chunk after an update. Reset the local demo and reload to recover.
          </p>
          {error?.message ? (
            <pre
              style={{
                margin: "14px 0 0",
                padding: "12px 14px",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                background: "#171510",
                border: "1px solid rgba(244,239,228,.18)",
                borderRadius: 10,
                fontSize: 12,
                lineHeight: 1.5,
                color: "#d8d1c2",
              }}
            >
              {error.message}
            </pre>
          ) : null}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 20 }}>
            <button
              type="button"
              onClick={resetDemoAndGoHome}
              style={{ ...buttonBase, background: "#ffd400", color: "#0d0c0a", border: "1px solid #ffd400" }}
            >
              Reset demo data &amp; reload
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                ...buttonBase,
                background: "transparent",
                color: "#f4efe4",
                border: "1px solid rgba(244,239,228,.3)",
              }}
            >
              Reload page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
