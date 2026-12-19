"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isCoachLikeRole } from "@/lib/authRoles";

const COACH_ROUTES = [
  "/dashboard",
  "/athletes",
  "/chat",
  "/todo",
  "/programs",
] as const;

const ATHLETE_ROUTES = [
  "/dashboard",
  "/programs",
  "/chat",
  "/profile",
  "/data",
  "/merch",
  "/meet-week",
  "/invulscore",
] as const;

export function usePrefetchAppRoutes(role: string | null | undefined) {
  const router = useRouter();

  useEffect(() => {
    if (!role) return;

    const routes = isCoachLikeRole(role)
      ? COACH_ROUTES
      : role === "atleet"
        ? ATHLETE_ROUTES
        : COACH_ROUTES;

    let cancelled = false;
    let index = 0;
    const timeoutIds: number[] = [];
    const idleIds: number[] = [];
    const requestIdle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback.bind(window)
        : null;

    // Stagger route prefetches so mobile cold starts aren't saturated.
    function schedule(next: () => void, delayMs: number) {
      if (requestIdle) {
        idleIds.push(requestIdle(next, { timeout: delayMs + 1500 }));
        return;
      }
      timeoutIds.push(window.setTimeout(next, delayMs));
    }

    function prefetchNext() {
      if (cancelled || index >= routes.length) return;
      router.prefetch(routes[index]);
      index += 1;
      if (index >= routes.length) return;
      schedule(prefetchNext, 350);
    }

    schedule(prefetchNext, 600);

    return () => {
      cancelled = true;
      for (const id of timeoutIds) window.clearTimeout(id);
      if (typeof window.cancelIdleCallback === "function") {
        for (const id of idleIds) window.cancelIdleCallback(id);
      }
    };
  }, [router, role]);
}
