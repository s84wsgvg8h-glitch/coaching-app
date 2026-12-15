"use client";

import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  buildCommandItems,
  filterCommandItems,
  loadCommandPaletteData,
  type CommandItem,
} from "@/lib/commandPaletteSearch";
import { prefetchCoachAthleteProgramEntries } from "@/hooks/useAthleteProgramEntry";
import { queryKeys } from "@/lib/queryKeys";
import { athleteQueryDefaults } from "@/lib/queryOptions";

type UseCommandPaletteSearchOptions = {
  enabled?: boolean;
};

export function useCommandPaletteSearch({
  enabled = true,
}: UseCommandPaletteSearchOptions = {}) {
  const { role, userId } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.commandPalette(userId, role),
    queryFn: () => loadCommandPaletteData(userId, role),
    enabled: enabled && Boolean(userId && role),
    ...athleteQueryDefaults,
  });

  useEffect(() => {
    if (!enabled || !query.data || !userId) return;
    if (!isCoachLikeRole(role) || query.data.athletes.length === 0) return;

    // Prefetch program entry links only after the user opened/focused search.
    void prefetchCoachAthleteProgramEntries(
      queryClient,
      userId,
      query.data.athletes.map((athlete) => athlete.id),
      Math.min(query.data.athletes.length, 8),
    );
  }, [enabled, query.data, queryClient, role, userId]);

  const athletes = query.data?.athletes ?? [];
  const athleteDetails = query.data?.athleteDetails ?? [];
  const programs = query.data?.programs ?? [];
  const athleteProgramHref = query.data?.athleteProgramHref ?? null;

  const items = useMemo(
    () => buildCommandItems(role, athletes, programs, athleteProgramHref),
    [athleteProgramHref, athletes, programs, role],
  );

  const athleteDetailsById = useMemo(
    () => new Map(athleteDetails.map((athlete) => [athlete.id, athlete])),
    [athleteDetails],
  );

  return {
    items,
    athleteDetails,
    athleteDetailsById,
    loading: query.isLoading && enabled,
    role,
  };
}

export function useFilteredCommandItems(items: CommandItem[], query: string) {
  return useMemo(() => filterCommandItems(items, query), [items, query]);
}
