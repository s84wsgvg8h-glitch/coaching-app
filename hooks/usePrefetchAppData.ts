"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isCoachLikeRole } from "@/lib/authRoles";
import { prefetchAthleteCoachChatPreview } from "@/hooks/useAthleteCoachChatPreview";
import { prefetchAthleteFillScore } from "@/hooks/useAthleteFillScore";
import {
  getCachedAthleteProgramHref,
  prefetchAthleteProgramEntry,
  prefetchCoachAthleteProgramEntries,
} from "@/hooks/useAthleteProgramEntry";
import { prefetchChatOverview } from "@/hooks/useChatOverview";
import { prefetchCoachCalendarEvents } from "@/hooks/useCoachCalendarEvents";
import { prefetchCoachTodos } from "@/hooks/useCoachTodosQuery";
import { prefetchNotificationCount } from "@/hooks/useNotificationCount";
import { prefetchTeamEngagementScore } from "@/hooks/useTeamEngagementScore";
import { getCoachLastAthleteId } from "@/lib/coachLastAthlete";
import { loadCoachProgramAthletes } from "@/lib/coachProgramAthletes";
import {
  prefetchAllCoachProgramsForOffline,
  prefetchAthleteProgramsForOffline,
} from "@/lib/programOfflinePrefetch";
import { prefetchProgramWeekFromHref, parseProgramWeekHref } from "@/lib/prefetchProgramWeekFromHref";
import { cacheAllWeeksForBlock } from "@/lib/programWeekCoreClient";
import { readAthleteProgramHrefSession } from "@/lib/programEntrySessionCache";
import { queryKeys } from "@/lib/queryKeys";
import { getRealSupabase } from "@/lib/supabaseClient";

const OFFLINE_PREFETCH_TTL_MS = 10 * 60_000;

function shouldRunOfflinePrefetch(userId: string) {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;

  try {
    const key = `lc-offline-prefetch-at:${userId}`;
    const last = Number(window.sessionStorage.getItem(key) || "0");
    if (Number.isFinite(last) && Date.now() - last < OFFLINE_PREFETCH_TTL_MS) {
      return false;
    }
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // ignore sessionStorage errors
  }

  return true;
}

function scheduleIdlePrefetch(callback: () => void) {
  if (typeof window === "undefined") return;

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(() => callback(), { timeout: 4000 });
    return;
  }

  globalThis.setTimeout(callback, 1500);
}

async function prefetchAthleteProfile(userId: string) {
  const client = getRealSupabase();
  const { PROFILE_DETAILS_SELECT } = await import("@/lib/profileDetails");
  const { data } = await client
    .from("profiles")
    .select(PROFILE_DETAILS_SELECT)
    .eq("id", userId)
    .maybeSingle();

  if (data) {
    return data;
  }

  return null;
}

export function usePrefetchAppData(
  userId: string,
  role: string,
  fullName: string,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const prefetchedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !userId || !role || prefetchedRef.current) return;
    prefetchedRef.current = true;

    void (async () => {
      if (role === "atleet") {
        await Promise.all([
          prefetchAthleteProgramEntry(queryClient, userId, userId),
          prefetchAthleteFillScore(queryClient, userId, fullName),
          prefetchAthleteCoachChatPreview(queryClient, userId),
          prefetchNotificationCount(queryClient, userId, role),
          prefetchChatOverview(queryClient, userId, role),
        ]);

        void prefetchAthleteProfile(userId);

        const href =
          getCachedAthleteProgramHref(queryClient, userId, userId) ??
          readAthleteProgramHrefSession();

        if (href && href !== "/programs") {
          await prefetchProgramWeekFromHref(queryClient, href, {
            userId,
            role,
          });
        }

        scheduleIdlePrefetch(() => {
          void import("@/components/chat/ChatApp");
          void import("@/app/kennisbank/page");
          void import("@/app/statistics/page");

          if (shouldRunOfflinePrefetch(userId)) {
            if (href && href !== "/programs") {
              const parsed = parseProgramWeekHref(href);
              if (parsed) {
                void cacheAllWeeksForBlock(parsed.blockId, { userId, role });
              }
            }
            // Cache the athlete's full program locally for offline use off the critical path.
            void prefetchAthleteProgramsForOffline(userId, { userId, role });
          }
        });

        return;
      }

      if (isCoachLikeRole(role)) {
        await Promise.all([
          prefetchNotificationCount(queryClient, userId, role),
          prefetchChatOverview(queryClient, userId, role),
          prefetchCoachCalendarEvents(queryClient, userId),
          prefetchCoachTodos(queryClient, userId, role),
          prefetchTeamEngagementScore(queryClient, userId, role),
        ]);

        scheduleIdlePrefetch(() => {
          void import("@/components/chat/ChatApp");
          void import("@/app/programs/page");
          void import("@/app/athletes/page");

          void (async () => {
            const athletes = await loadCoachProgramAthletes(userId);
            queryClient.setQueryData(
              queryKeys.coachProgramAthletes(userId),
              athletes,
            );

            const lastAthleteId = getCoachLastAthleteId();
            const prefetchIds = [
              ...(lastAthleteId ? [lastAthleteId] : []),
              ...athletes.map((athlete) => athlete.id),
            ];

            await prefetchCoachAthleteProgramEntries(
              queryClient,
              userId,
              prefetchIds,
            );

            if (lastAthleteId) {
              const href = getCachedAthleteProgramHref(
                queryClient,
                lastAthleteId,
                userId,
              );
              if (href && href !== "/programs") {
                await prefetchProgramWeekFromHref(queryClient, href, {
                  userId,
                  role,
                });
              }
            }

            if (shouldRunOfflinePrefetch(userId)) {
              if (lastAthleteId) {
                const href = getCachedAthleteProgramHref(
                  queryClient,
                  lastAthleteId,
                  userId,
                );
                const parsed = href ? parseProgramWeekHref(href) : null;
                if (parsed) {
                  void cacheAllWeeksForBlock(parsed.blockId, { userId, role });
                }
              }

              // Cache every athlete program locally for offline coaching.
              void prefetchAllCoachProgramsForOffline(userId, {
                userId,
                role,
                prioritizeAthleteIds: lastAthleteId ? [lastAthleteId] : [],
                concurrency: 2,
              });
            }
          })();
        });
      }
    })();
  }, [enabled, fullName, queryClient, role, userId]);
}
