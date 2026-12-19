import { formatCanonicalSetMetrics } from "@/lib/canonicalSetRow";
import { supabase } from "@/lib/supabaseClient";
import {
  addDays,
  formatShortDate,
  type BwWeekOption,
} from "@/lib/chatBwData";
import {
  fetchAllByAthleteId,
  fetchAllByInFilter,
} from "@/lib/supabaseChunkedQuery";
import {
  categorizeLift,
  matchesLiftVariantFilter,
  TONNAGE_LIFT_VARIANT_FILTER,
  type LiftVariantFilter,
} from "@/lib/statisticsLiftCatalog";

export type SbdLift = "squat" | "bench" | "deadlift";

export type LiftVolume = {
  sets: number;
  reps: number;
  tonnage: number;
};

export type WeeklyVolumeRow = {
  id: string;
  date: string;
  weekStartDate: string;
  blockId: string;
  blockTitle: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  squat: LiftVolume;
  bench: LiftVolume;
  deadlift: LiftVolume;
};

const SBD_LIFTS: SbdLift[] = ["squat", "bench", "deadlift"];

export function formatLiftLabel(lift: SbdLift) {
  if (lift === "squat") return "Squat";
  if (lift === "bench") return "Bench";
  return "Deadlift";
}

export function formatVolumeWeekOptionLabel(week: BwWeekOption) {
  const start = formatShortDate(week.firstFilledDate);
  const end = formatShortDate(week.lastFilledDate);
  const dateRange = start === end ? start : `${start} – ${end}`;

  return `${week.blockTitle} · ${week.weekTitle} (${dateRange})`;
}

function emptyLiftVolume(): LiftVolume {
  return { sets: 0, reps: 0, tonnage: 0 };
}

/**
 * Map an exercise name onto an SBD family using the shared lift catalog.
 * Returns null for accessories / unclassified names (same as e1RM).
 */
export function classifySbdLift(exerciseName: string): SbdLift | null {
  return categorizeLift(exerciseName)?.lift ?? null;
}

/**
 * Lift family for volume/tonnage. Default = full SBD family (quaternary),
 * independent of the e1RM Primary/Secondary/Tertiary chart menu.
 */
export function resolveVolumeLift(
  exerciseName: string,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): SbdLift | null {
  const classification = categorizeLift(exerciseName);
  if (!classification) return null;
  if (!matchesLiftVariantFilter(classification, variantFilter)) return null;
  return classification.lift;
}

export type VolumeLoggedSetInput = {
  exerciseName: string;
  coachLoad: string | null;
  coachReps: string | null;
  athleteWeight: string | null;
  athleteReps: string | null;
  /** Optional — when present, counts toward active-set detection. */
  athleteRpe?: string | null;
  /** See `CanonicalSetInput.athleteRowExists`. Default: no athlete DB row. */
  athleteRowExists?: boolean;
  blockId: string;
  blockTitle: string;
  blockStartDate: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  dayNumber: number;
};

/**
 * Pure weekly SBD volume aggregation — full lift family (all variants by default).
 * Weight/reps/tonnage come from `formatCanonicalSetMetrics` (same as Statistics
 * set rows). No RPE gate: every logged set with weight×reps counts toward tonnage.
 */
export function aggregateWeeklySbdVolume(
  sets: VolumeLoggedSetInput[],
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): WeeklyVolumeRow[] {
  const volumeByWeek = new Map<string, WeeklyVolumeRow>();

  for (const setRow of sets) {
    const lift = resolveVolumeLift(setRow.exerciseName, variantFilter);
    if (!lift) continue;
    if (!setRow.blockStartDate) continue;

    const date = addDays(
      setRow.blockStartDate,
      (setRow.weekNumber - 1) * 7 + (setRow.dayNumber - 1),
    );
    if (!date) continue;

    const weekStartDate =
      addDays(setRow.blockStartDate, (setRow.weekNumber - 1) * 7) || date;

    const weekKey = `${setRow.blockId}:${setRow.weekId}`;
    const existing =
      volumeByWeek.get(weekKey) ||
      ({
        id: weekKey,
        date,
        weekStartDate,
        blockId: setRow.blockId,
        blockTitle: setRow.blockTitle || "Block",
        weekId: setRow.weekId,
        weekTitle: setRow.weekTitle || `Week ${setRow.weekNumber}`,
        weekNumber: setRow.weekNumber,
        squat: emptyLiftVolume(),
        bench: emptyLiftVolume(),
        deadlift: emptyLiftVolume(),
      } satisfies WeeklyVolumeRow);

    const metrics = formatCanonicalSetMetrics({
      coachLoad: setRow.coachLoad,
      coachReps: setRow.coachReps,
      exerciseName: setRow.exerciseName,
      athleteWeight: setRow.athleteWeight,
      athleteReps: setRow.athleteReps,
      athleteRpe: setRow.athleteRpe ?? null,
      athleteRowExists: setRow.athleteRowExists,
    });

    // Cleared athlete rows must not inflate set counts or tonnage.
    if (!metrics.isActive) continue;

    existing[lift].sets += 1;

    if (metrics.reps !== null) {
      existing[lift].reps += metrics.reps;
    }
    if (metrics.tonnage !== null) {
      existing[lift].tonnage += metrics.tonnage;
    }

    volumeByWeek.set(weekKey, existing);
  }

  return Array.from(volumeByWeek.values())
    .filter(
      (row) =>
        row.squat.sets + row.bench.sets + row.deadlift.sets > 0 ||
        row.squat.reps + row.bench.reps + row.deadlift.reps > 0,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function buildVolumeWeekOptions(rows: WeeklyVolumeRow[]): BwWeekOption[] {
  const grouped = new Map<string, WeeklyVolumeRow[]>();

  for (const row of rows) {
    const existing = grouped.get(row.id) || [];
    existing.push(row);
    grouped.set(row.id, existing);
  }

  return Array.from(grouped.entries())
    .map(([id, weekRows]) => {
      const sorted = [...weekRows].sort((a, b) => a.date.localeCompare(b.date));
      const first = sorted[0];

      return {
        id,
        blockId: first.blockId,
        weekId: first.weekId,
        blockTitle: first.blockTitle,
        weekTitle: first.weekTitle,
        weekNumber: first.weekNumber,
        firstFilledDate: sorted[0].date,
        lastFilledDate: sorted[sorted.length - 1].date,
      };
    })
    .sort((a, b) => {
      const blockCompare = a.blockTitle.localeCompare(b.blockTitle);
      if (blockCompare !== 0) return blockCompare;
      return a.weekNumber - b.weekNumber;
    });
}

export function filterVolumeRowsByDateRange(
  rows: WeeklyVolumeRow[],
  startDate: string,
  endDate: string,
) {
  return rows.filter((row) => {
    if (startDate && row.date < startDate) return false;
    if (endDate && row.date > endDate) return false;
    return true;
  });
}

export function findVolumeWeekOption(weekOptions: BwWeekOption[], weekId: string) {
  return weekOptions.find((option) => option.id === weekId);
}

export function resolveVolumeDateRangeFromWeeks(
  weekOptions: BwWeekOption[],
  beginWeekId: string,
  endWeekId: string,
  allStartDate: string,
  allEndDate: string,
) {
  if (!beginWeekId && !endWeekId) {
    return { startDate: allStartDate, endDate: allEndDate };
  }

  const beginWeek = beginWeekId
    ? findVolumeWeekOption(weekOptions, beginWeekId)
    : undefined;
  const endWeek = endWeekId
    ? findVolumeWeekOption(weekOptions, endWeekId)
    : undefined;

  let startDate = beginWeek?.firstFilledDate || allStartDate;
  let endDate = endWeek?.lastFilledDate || allEndDate;

  if (beginWeek && endWeek) {
    const beginIndex = weekOptions.findIndex((option) => option.id === beginWeek.id);
    const endIndex = weekOptions.findIndex((option) => option.id === endWeek.id);

    if (beginIndex > endIndex) {
      startDate = endWeek.firstFilledDate;
      endDate = beginWeek.lastFilledDate;
    }
  }

  if (startDate > endDate) {
    if (beginWeek && !endWeek) {
      endDate = beginWeek.lastFilledDate;
    } else if (endWeek && !beginWeek) {
      startDate = endWeek.firstFilledDate;
    }
  }

  return { startDate, endDate };
}

export function sumLiftVolume(rows: WeeklyVolumeRow[], lift: SbdLift): LiftVolume {
  return rows.reduce(
    (total, row) => ({
      sets: total.sets + row[lift].sets,
      reps: total.reps + row[lift].reps,
      tonnage: total.tonnage + row[lift].tonnage,
    }),
    emptyLiftVolume(),
  );
}

export function formatTonnage(value: number) {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}t`;
  }
  return `${Math.round(value)}kg`;
}

export function buildTonnageChartData(rows: WeeklyVolumeRow[]) {
  return rows.map((row) => ({
    id: row.id,
    label: row.weekTitle,
    squat: row.squat.tonnage,
    bench: row.bench.tonnage,
    deadlift: row.deadlift.tonnage,
  }));
}

export function buildTonnageChartDataForLift(
  rows: WeeklyVolumeRow[],
  lift: SbdLift,
) {
  return rows.map((row) => ({
    id: row.id,
    label: row.weekTitle,
    value: row[lift].tonnage,
  }));
}

export function sumAllLiftVolume(rows: WeeklyVolumeRow[]) {
  return SBD_LIFTS.reduce(
    (totals, lift) => {
      totals[lift] = sumLiftVolume(rows, lift);
      return totals;
    },
    {} as Record<SbdLift, LiftVolume>,
  );
}

export async function loadAthleteSbdVolumeData(athleteId: string) {
  const { data: blocks, error: blocksError } = await supabase
    .from("program_blocks")
    .select("id, title, start_date")
    .eq("athlete_id", athleteId)
    .order("start_date", { ascending: true });

  if (blocksError) {
    throw new Error(blocksError.message);
  }

  if (!blocks?.length) {
    return [] as WeeklyVolumeRow[];
  }

  const blockById = Object.fromEntries(blocks.map((block) => [block.id, block]));
  const blockIds = blocks.map((block) => block.id);

  const { data: weeks, error: weeksError } = await fetchAllByInFilter<{
    id: string;
    title: string;
    week_number: number;
    program_block_id: string;
  }>(
    "program_weeks",
    "program_block_id",
    blockIds,
    "id, title, week_number, program_block_id",
    [{ column: "week_number", ascending: true }],
  );

  if (weeksError) {
    throw new Error(weeksError);
  }

  if (!weeks.length) {
    return [] as WeeklyVolumeRow[];
  }

  const weekById = Object.fromEntries(weeks.map((week) => [week.id, week]));
  const weekIds = weeks.map((week) => week.id);

  const { data: days, error: daysError } = await fetchAllByInFilter<{
    id: string;
    title: string;
    day_number: number;
    program_week_id: string;
  }>(
    "program_days",
    "program_week_id",
    weekIds,
    "id, title, day_number, program_week_id",
    [{ column: "day_number", ascending: true }],
  );

  if (daysError) {
    throw new Error(daysError);
  }

  if (!days.length) {
    return [] as WeeklyVolumeRow[];
  }

  const dayById = Object.fromEntries(days.map((day) => [day.id, day]));
  const dayIds = days.map((day) => day.id);

  const { data: exercises, error: exercisesError } = await fetchAllByInFilter<{
    id: string;
    name: string;
    program_day_id: string;
    load: string | null;
    reps: string | null;
  }>("program_exercises", "program_day_id", dayIds, "id, name, program_day_id, load, reps");

  if (exercisesError) {
    throw new Error(exercisesError);
  }

  if (!exercises.length) {
    return [] as WeeklyVolumeRow[];
  }

  const exerciseById = Object.fromEntries(
    exercises.map((exercise) => [exercise.id, exercise]),
  );
  const exerciseIdSet = new Set(exercises.map((exercise) => exercise.id));

  const { data: athleteSets, error: setRowsError } = await fetchAllByAthleteId<{
    program_exercise_id: string;
    athlete_id: string;
    reps: string | null;
    weight: string | null;
  }>(
    "athlete_exercise_sets",
    athleteId,
    "program_exercise_id, athlete_id, reps, weight",
  );

  if (setRowsError) {
    throw new Error(setRowsError);
  }

  const loggedSets: VolumeLoggedSetInput[] = [];

  for (const setRow of athleteSets || []) {
    if (!exerciseIdSet.has(setRow.program_exercise_id)) continue;

    const exercise = exerciseById[setRow.program_exercise_id];
    if (!exercise) continue;

    const day = dayById[exercise.program_day_id];
    if (!day) continue;

    const week = weekById[day.program_week_id];
    if (!week) continue;

    const block = blockById[week.program_block_id];
    if (!block?.start_date) continue;

    loggedSets.push({
      exerciseName: exercise.name || "",
      coachLoad: exercise.load,
      coachReps: exercise.reps,
      athleteWeight: setRow.weight,
      athleteReps: setRow.reps,
      blockId: block.id,
      blockTitle: block.title || "Block",
      blockStartDate: block.start_date,
      weekId: week.id,
      weekTitle: week.title || `Week ${week.week_number}`,
      weekNumber: week.week_number,
      dayNumber: day.day_number,
    });
  }

  return aggregateWeeklySbdVolume(loggedSets);
}
