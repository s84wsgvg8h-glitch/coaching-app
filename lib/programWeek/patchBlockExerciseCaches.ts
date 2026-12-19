import type { QueryClient } from "@tanstack/react-query";
import type { ProgramWeekCoreData } from "@/lib/programWeekCoreLoader";
import { persistProgramWeekSnapshot } from "@/lib/programWeekCoreClient";
import { getStoredProgramWeek } from "@/lib/programWeekLocalStore";
import { queryKeys } from "@/lib/queryKeys";
import type { ProgramExercise } from "@/lib/programWeek/types";

function patchExercisesByDay(
  exercisesByDay: Record<string, ProgramExercise[]>,
  exerciseIds: Set<string>,
  patch: Record<string, string | number | null>,
) {
  let changed = false;
  const next: Record<string, ProgramExercise[]> = {};

  for (const [dayId, exercises] of Object.entries(exercisesByDay || {})) {
    next[dayId] = (exercises || []).map((exercise) => {
      if (!exerciseIds.has(exercise.id)) return exercise;
      changed = true;
      return { ...exercise, ...patch };
    });
  }

  return changed ? next : null;
}

function patchCoreData(
  data: ProgramWeekCoreData,
  exerciseIds: Set<string>,
  patch: Record<string, string | number | null>,
) {
  const nextExercisesByDay = patchExercisesByDay(
    data.exercisesByDay,
    exerciseIds,
    patch,
  );
  if (!nextExercisesByDay) return null;
  return { ...data, exercisesByDay: nextExercisesByDay };
}

/**
 * Immediately apply an exercise field patch to all cached weeks in a block
 * (React Query + IndexedDB) so navigating to another week shows the update
 * without waiting for a network reload.
 */
export async function patchBlockExerciseCaches(input: {
  queryClient: QueryClient;
  blockId: string;
  weekIds: string[];
  exerciseIds: string[];
  patch: Record<string, string | number | null>;
}) {
  const { queryClient, blockId, weekIds, exerciseIds, patch } = input;
  if (!blockId || exerciseIds.length === 0 || Object.keys(patch).length === 0) {
    return;
  }

  const idSet = new Set(exerciseIds);
  const touchedWeekIds = new Set<string>();

  for (const [key, data] of queryClient.getQueriesData<ProgramWeekCoreData>({
    queryKey: ["program-week-core", blockId],
  })) {
    if (!data || typeof data !== "object") continue;
    const next = patchCoreData(data, idSet, patch);
    if (!next) continue;
    queryClient.setQueryData(key, next);
    const weekId =
      typeof key[2] === "string"
        ? key[2]
        : data.week?.id || "";
    if (weekId) touchedWeekIds.add(weekId);
  }

  const weeksToPersist = weekIds.length > 0 ? weekIds : [...touchedWeekIds];

  await Promise.all(
    weeksToPersist.map(async (weekId) => {
      const cached = queryClient.getQueryData<ProgramWeekCoreData>(
        queryKeys.programWeekCore(blockId, weekId),
      );
      if (cached) {
        await persistProgramWeekSnapshot(blockId, weekId, cached);
        return;
      }

      const stored = await getStoredProgramWeek(blockId, weekId);
      if (!stored?.data) return;
      const next = patchCoreData(stored.data, idSet, patch);
      if (!next) return;
      queryClient.setQueryData(queryKeys.programWeekCore(blockId, weekId), next);
      await persistProgramWeekSnapshot(blockId, weekId, next);
    }),
  );
}
