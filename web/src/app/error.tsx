"use client";

import { useEffect } from "react";

function resetDemoAndGoHome() {
  try {
    window.localStorage.removeItem("pixo-local-demo-v1");
  } catch {
    // Storage may be unavailable; the reload still helps with stale chunks.
  }
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  window.location.assign(`${basePath}/`);
}

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("PIXO client error:", error);
  }, [error]);

  return (
    <div className="error-page">
      <p className="section-kicker">Something hit a wall</p>
      <h1>The paint didn&apos;t stick.</h1>
      <p className="error-lede">
        A client-side error interrupted this page. It is usually stale local demo data from an older version, or a
        leftover chunk after an update. Resetting the local demo fixes it.
      </p>
      {error?.message ? <pre className="error-detail">{error.message}</pre> : null}
      <div className="error-actions">
        <button type="button" className="btn btn-primary" onClick={resetDemoAndGoHome}>
          Reset demo data &amp; reload
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => reset()}>
          Try again
        </button>
      </div>
    </div>
  );
}
