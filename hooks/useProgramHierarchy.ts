"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  loadAthleteProgramOutline,
  loadProgramHierarchy,
  loadProgramWeekDetail,
  type ProgramHierarchy,
  type ProgramOutline,
  type ProgramWeekDetail,
} from "@/lib/programData";
import { queryKeys } from "@/lib/queryKeys";
import { athleteQueryDefaults } from "@/lib/queryOptions";
import { supabase } from "@/lib/supabaseClient";

export type ProgramAthleteDirectoryRow = {
  id: string;
  name: string;
};

async function loadProgramAthleteDirectory(
  userId: string,
  role: string,
): Promise<ProgramAthleteDirectoryRow[]> {
  if (!isCoachLikeRole(role)) {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("id", userId)
      .maybeSingle();
    return [
      {
        id: userId,
        name: data?.full_name || "Jij",
      },
    ];
  }

  let query = supabase
    .from("profiles")
    .select("id, full_name")
    .eq("role", "atleet")
    .order("full_name", { ascending: true });

  if (role === "coach") {
    query = query.eq("coach_id", userId);
  }

  const { data } = await query;
  return (data || []).map((row) => ({
    id: row.id as string,
    name: (row.full_name as string | null) || "Atleet",
  }));
}

export function useProgramAthleteDirectory(
  userId: string,
  role: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.programAthleteDirectory(userId, role),
    queryFn: () => loadProgramAthleteDirectory(userId, role),
    enabled: enabled && Boolean(userId && role),
    ...athleteQueryDefaults,
  });
}

export function useProgramHierarchyForAthlete(
  userId: string,
  role: string,
  athleteId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.programHierarchy(userId, role, athleteId),
    queryFn: async (): Promise<ProgramHierarchy> => {
      const { data, error } = await loadProgramHierarchy({
        userId,
        role,
        athleteId,
      });
      if (error || !data) {
        throw new Error(error || "Programmagegevens laden mislukt.");
      }
      return data;
    },
    enabled: enabled && Boolean(userId && role && athleteId),
    ...athleteQueryDefaults,
    refetchOnWindowFocus: true,
  });
}

export function useProgramOutlineForAthlete(
  userId: string,
  role: string,
  athleteId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.programOutline(userId, role, athleteId),
    queryFn: async (): Promise<ProgramOutline> => {
      const { data, error } = await loadAthleteProgramOutline({
        userId,
        role,
        athleteId,
      });
      if (error || !data) {
        throw new Error(error || "Program-outline laden mislukt.");
      }
      return data;
    },
    enabled: enabled && Boolean(userId && role && athleteId),
    ...athleteQueryDefaults,
    // Ruwe data: refresh when the browser tab becomes active again.
    refetchOnWindowFocus: true,
  });
}

export function useProgramWeekDetail(
  athleteId: string,
  weekId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.programWeekDetail(athleteId, weekId),
    queryFn: async (): Promise<ProgramWeekDetail> => {
      const { data, error } = await loadProgramWeekDetail({
        weekId,
        athleteId,
      });
      if (error || !data) {
        throw new Error(error || "Weekgegevens laden mislukt.");
      }
      return data;
    },
    enabled: enabled && Boolean(athleteId && weekId),
    ...athleteQueryDefaults,
    refetchOnWindowFocus: true,
  });
}

export function prefetchProgramHierarchyForAthlete(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  role: string,
  athleteId: string,
) {
  if (!athleteId) return Promise.resolve();
  return queryClient.prefetchQuery({
    queryKey: queryKeys.programHierarchy(userId, role, athleteId),
    queryFn: async (): Promise<ProgramHierarchy> => {
      const { data, error } = await loadProgramHierarchy({
        userId,
        role,
        athleteId,
      });
      if (error || !data) {
        throw new Error(error || "Programmagegevens laden mislukt.");
      }
      return data;
    },
    ...athleteQueryDefaults,
  });
}

export function prefetchProgramOutlineForAthlete(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  role: string,
  athleteId: string,
) {
  if (!athleteId) return Promise.resolve();
  return queryClient.prefetchQuery({
    queryKey: queryKeys.programOutline(userId, role, athleteId),
    queryFn: async (): Promise<ProgramOutline> => {
      const { data, error } = await loadAthleteProgramOutline({
        userId,
        role,
        athleteId,
      });
      if (error || !data) {
        throw new Error(error || "Program-outline laden mislukt.");
      }
      return data;
    },
    ...athleteQueryDefaults,
  });
}
