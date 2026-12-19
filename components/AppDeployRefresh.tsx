"use client";

import { useEffect } from "react";
import { refreshAppIfStale } from "@/lib/nativeAppRefresh";

/** Reload the web app when production deploy version changes (stale CDN/browser cache). */
export default function AppDeployRefresh() {
  useEffect(() => {
    // Never block first paint: wait for idle / a short delay so the version
    // check cannot delay render or bounce a fresh cold load.
    const run = () => {
      void refreshAppIfStale({ immediate: false });
    };

    let idleId: number | null = null;
    let timeoutId: number | null = null;
    const requestIdle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback.bind(window)
        : null;

    if (requestIdle) {
      idleId = requestIdle(run, { timeout: 4000 });
    } else {
      timeoutId = window.setTimeout(run, 1500);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void refreshAppIfStale({ immediate: false });
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, []);

  return null;
}
