"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { athleteQueryDefaults } from "@/lib/queryOptions";
import { loadVerenigingTodos } from "@/lib/verenigingTodos";

export function useVerenigingTodos(coachId: string) {
  return useQuery({
    queryKey: queryKeys.verenigingTodos(coachId),
    queryFn: () => loadVerenigingTodos(coachId),
    enabled: Boolean(coachId),
    ...athleteQueryDefaults,
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
  });
}
