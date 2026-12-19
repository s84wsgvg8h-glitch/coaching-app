"use client";

import { useQuery } from "@tanstack/react-query";
import { loadKnkfCoachRegistrationNeeds } from "@/lib/knkfCoachRegistrationAlerts";
import { queryKeys } from "@/lib/queryKeys";
import { athleteQueryDefaults } from "@/lib/queryOptions";

export function useKnkfCoachRegistrationNeeds(coachId: string) {
  return useQuery({
    queryKey: queryKeys.knkfCoachRegistrationNeeds(coachId),
    queryFn: () => loadKnkfCoachRegistrationNeeds(coachId),
    enabled: Boolean(coachId),
    ...athleteQueryDefaults,
    staleTime: 2 * 60_000,
    refetchOnMount: false,
  });
}
