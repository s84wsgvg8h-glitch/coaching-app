import {
  addDays,
  formatShortDate,
  type BwWeekOption,
} from "@/lib/chatBwData";
import { getCoachRepsDefault } from "@/lib/athleteSetDefaults";
import { formatCanonicalSetMetrics } from "@/lib/canonicalSetRow";
import {
  getProgramExerciseSetCount,
  parseSetNumber,
} from "@/lib/exercisePrescription";
import {
  classifySbdLift,
  formatLiftLabel,
  type SbdLift,
  type WeeklyVolumeRow,
} from "@/lib/chatVolumeData";
import {
  categorizeLift,
  matchesLiftVariantFilter,
  TONNAGE_LIFT_VARIANT_FILTER,
  type LiftVariantFilter,
} from "@/lib/statisticsLiftCatalog";
import { buildSharedE1rmWeekDomain } from "@/lib/statisticsE1rm";

/**
 * Canonical set row for all Statistics charts, KPIs, Extra grafieken, and
 * volume aggregation. Built only via `buildStatisticsSetRows` →
 * `formatCanonicalSetMetrics` (see `lib/canonicalSetRow.ts`).
 *
 * weekKey = `${blockId}:${weekId}` — never weekNumber alone.
 */
export type StatisticsSetRow = {
  athleteId: string;
  blockId: string;
  blockTitle: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  weekKey: string;
  weekStartDate: string;
  date: string;
  exerciseName: string;
  /** Effective reps (athlete → coach when set is active). */
  reps: number | null;
  /** Effective weight kg (athlete → coach kg when set is active). */
  weight: number | null;
  /** Athlete-logged RPE only. */
  rpe: number | null;
  e1rm: number | null;
  /** weight × reps for this set when both valid. */
  tonnage: number | null;
  sbdLift: SbdLift | null;
  /** % of weight vs 1RM-in-effect (Statistics charts). */
  intensityPct: number | null;
};

export type StatisticsBwRow = {
  athleteId: string;
  blockId: string;
  blockTitle: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  weekKey: string;
  weekStartDate: string;
  date: string;
  bw: number;
};

export type StatisticsFatigueRow = {
  athleteId: string;
  blockId: string;
  blockTitle: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  weekKey: string;
  weekStartDate: string;
  date: string;
  fatigue: number;
};

export type StatisticsRecoveryRow = {
  athleteId: string;
  blockId: string;
  blockTitle: string;
  weekId: string;
  weekTitle: string;
  weekNumber: number;
  weekKey: string;
  weekStartDate: string;
  date: string;
  recovery: number;
};

export type DateRange = {
  startDate: string;
  endDate: string;
};

export type WeekChartPoint = {
  label: string;
  weekLabel: string;
  weekKey: string;
  shortBlockLabel: string;
  blockId: string;
  weekNumber: number;
  blockTitle: string;
  weekStartDate: string;
  date: string;
};

export type CombinedE1rmPoint = WeekChartPoint & {
  squat: number | null;
  bench: number | null;
  deadlift: number | null;
};

export type SingleValuePoint = WeekChartPoint & {
  value: number | null;
};

export type IntensityPoint = WeekChartPoint & {
  rpe: number | null;
  intensityPct: number | null;
};

export type LiftRpePoint = WeekChartPoint & {
  averageRpe: number | null;
  peakRpe: number | null;
};

export type DistributionBucket = {
  id: string;
  label: string;
  percent: number;
  count: number;
};

export const INTENSITY_DISTRIBUTION_BUCKETS = [
  { id: "lt70", label: "<70%", min: 0, max: 70 },
  { id: "70_80", label: "70-80%", min: 70, max: 80 },
  { id: "80_90", label: "80-90%", min: 80, max: 90 },
  { id: "90_plus", label: "90%+", min: 90, max: Number.POSITIVE_INFINITY },
] as const;

export const REP_DISTRIBUTION_BUCKETS = [
  { id: "1", label: "1", min: 1, max: 1 },
  { id: "2", label: "2", min: 2, max: 2 },
  { id: "3", label: "3", min: 3, max: 3 },
  { id: "4", label: "4", min: 4, max: 4 },
  { id: "5", label: "5", min: 5, max: 5 },
  { id: "6", label: "6", min: 6, max: 6 },
  { id: "7", label: "7", min: 7, max: 7 },
  { id: "8_plus", label: "8+", min: 8, max: Number.POSITIVE_INFINITY },
] as const;

function parseNumber(value: string | null | undefined) {
  if (!value) return null;

  const normalized = value
    .replace(",", ".")
    .replace("kg", "")
    .replace("KG", "")
    .trim();

  if (!normalized || normalized.includes("%")) return null;

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundMetric(value: number) {
  return Math.round(value * 10) / 10;
}

function average(values: number[]) {
  if (values.length === 0) return null;
  return roundMetric(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * @deprecated Profile-max / Epley intensity is no longer used on the Statistics
 * main path. Prefer `applyOneRmInEffectIntensityToRows`. Kept for any legacy
 * callers that still pass profile maxes explicitly.
 */
export function applyReferenceMaxesToRows(
  rows: StatisticsSetRow[],
  maxes: Record<SbdLift, number | null>,
): StatisticsSetRow[] {
  return rows.map((row) => {
    if (!row.sbdLift || row.weight === null || row.weight <= 0) {
      return row;
    }

    const referenceOneRm = maxes[row.sbdLift];
    let intensityPct: number | null = null;

    if (referenceOneRm && referenceOneRm > 0) {
      intensityPct = roundMetric((row.weight / referenceOneRm) * 100);
    } else if (row.e1rm !== null && row.e1rm > 0) {
      intensityPct = roundMetric((row.weight / row.e1rm) * 100);
    }

    return { ...row, intensityPct };
  });
}

/**
 * Set intensityPct vs running 1RM-in-effect (same basis as lift-tab distribution).
 * Non-SBD rows fall back to weight / set-e1RM when available.
 */
export function applyOneRmInEffectIntensityToRows(
  rows: StatisticsSetRow[],
): StatisticsSetRow[] {
  const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
  const oneRmByLift = new Map<SbdLift, Map<string, number>>();
  for (const lift of lifts) {
    oneRmByLift.set(lift, buildOneRmInEffectByWeek(rows, lift));
  }

  const runningByLift: Record<SbdLift, number | null> = {
    squat: null,
    bench: null,
    deadlift: null,
  };

  const indexed = rows.map((row, index) => ({ row, index }));
  const chronological = [...indexed].sort((a, b) => {
    const dateCompare = a.row.weekStartDate.localeCompare(b.row.weekStartDate);
    if (dateCompare !== 0) return dateCompare;
    return a.row.date.localeCompare(b.row.date);
  });

  const intensityByIndex: Array<number | null> = rows.map(() => null);

  for (const { row, index } of chronological) {
    if (row.weight === null || row.weight <= 0) {
      intensityByIndex[index] = null;
      continue;
    }

    if (row.sbdLift) {
      const weekOneRm = oneRmByLift.get(row.sbdLift)?.get(row.weekKey) ?? null;
      if (weekOneRm !== null) {
        const current = runningByLift[row.sbdLift];
        runningByLift[row.sbdLift] =
          current === null ? weekOneRm : Math.max(current, weekOneRm);
      }

      const oneRm =
        weekOneRm ??
        runningByLift[row.sbdLift] ??
        (row.e1rm !== null && row.e1rm > 0 ? row.e1rm : null);

      intensityByIndex[index] =
        oneRm !== null && oneRm > 0
          ? roundMetric((row.weight / oneRm) * 100)
          : null;
      continue;
    }

    intensityByIndex[index] =
      row.e1rm !== null && row.e1rm > 0
        ? roundMetric((row.weight / row.e1rm) * 100)
        : null;
  }

  return rows.map((row, index) => ({
    ...row,
    intensityPct: intensityByIndex[index] ?? null,
  }));
}

export type StatisticsAthleteSetInput = {
  program_exercise_id: string;
  athlete_id: string;
  /** When missing (legacy callers/tests), rows are not merged. */
  set_number?: number;
  reps: string | null;
  weight: string | null;
  rpe: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

function athleteSetRowTimestamp(row: StatisticsAthleteSetInput) {
  const value = row.updated_at || row.created_at || "";
  const timestamp = value ? new Date(value).getTime() : 0;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

/**
 * One row per (exercise, athlete, set_number) — same rule as Raw Data
 * `getLatestRowsBySetNumber`, so Statistics sums match logged sets.
 */
export function dedupeLatestAthleteSets<T extends StatisticsAthleteSetInput>(
  sets: T[],
): T[] {
  const latestByKey = new Map<string, T>();
  let legacySlot = 0;

  for (const row of sets) {
    const setSlot =
      row.set_number === undefined || row.set_number === null
        ? `legacy-${legacySlot++}`
        : row.set_number;
    const key = `${row.program_exercise_id}:${row.athlete_id}:${setSlot}`;
    const existing = latestByKey.get(key);
    if (!existing || athleteSetRowTimestamp(row) >= athleteSetRowTimestamp(existing)) {
      latestByKey.set(key, row);
    }
  }

  return Array.from(latestByKey.values());
}

export type StatisticsProgramExercise = {
  id: string;
  program_day_id: string;
  name: string | null;
  sets?: string | null;
  load?: string | null;
  reps?: string | null;
  rpe?: string | null;
};

export type StatisticsPrescriptionInput = {
  athleteId: string;
  exerciseById: Record<string, StatisticsProgramExercise>;
  dayById: Record<
    string,
    { id: string; program_week_id: string; day_number: number }
  >;
  weekById: Record<
    string,
    { id: string; program_block_id: string; title: string | null; week_number: number }
  >;
  blockById: Record<
    string,
    { id: string; athlete_id: string | null; title: string | null; start_date: string | null }
  >;
};

export type PrescribedVolumeMode = "sets" | "reps";

function parseCoachPrescribedRepsPerSet(
  exercise: StatisticsProgramExercise,
): number | null {
  const fromField = parseSetNumber(exercise.reps);
  if (fromField !== null && fromField > 0) return fromField;

  const fallback = getCoachRepsDefault({
    name: exercise.name || "",
    reps: exercise.reps ?? null,
    rpe: exercise.rpe ?? null,
    load: exercise.load ?? null,
  });
  const parsed = parseSetNumber(fallback);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function buildStatisticsSetRows(input: {
  sets: Array<StatisticsAthleteSetInput>;
  exerciseById: Record<string, StatisticsProgramExercise>;
  dayById: Record<string, { id: string; program_week_id: string; day_number: number }>;
  weekById: Record<
    string,
    { id: string; program_block_id: string; title: string | null; week_number: number }
  >;
  blockById: Record<
    string,
    { id: string; athlete_id: string | null; title: string | null; start_date: string | null }
  >;
  /** @deprecated Unused on the main path — intensity uses 1RM-in-effect. */
  referenceMaxes: Record<SbdLift, number | null>;
}): StatisticsSetRow[] {
  const rows: StatisticsSetRow[] = [];
  const dedupedAthleteSets = dedupeLatestAthleteSets(input.sets);
  const processedSlots = new Set<string>();

  function appendSetRow(
    exercise: StatisticsProgramExercise,
    setRow: StatisticsAthleteSetInput,
    athleteRowExists: boolean,
  ) {
    const day = input.dayById[exercise.program_day_id];
    const week = day ? input.weekById[day.program_week_id] : null;
    const block = week ? input.blockById[week.program_block_id] : null;

    if (!day || !week || !block?.athlete_id || !block.start_date) return;
    if (setRow.athlete_id !== block.athlete_id) return;

    const setNumber = setRow.set_number;
    const slotKey =
      setNumber === undefined || setNumber === null
        ? `${exercise.id}:${setRow.athlete_id}:legacy:${rows.length}`
        : `${exercise.id}:${setRow.athlete_id}:${setNumber}`;
    if (processedSlots.has(slotKey)) return;
    processedSlots.add(slotKey);

    const date = addDays(
      block.start_date,
      (week.week_number - 1) * 7 + (day.day_number - 1),
    );
    if (!date) return;

    const weekStartDate =
      addDays(block.start_date, (week.week_number - 1) * 7) || date;

    const metrics = formatCanonicalSetMetrics({
      coachLoad: exercise.load ?? null,
      coachReps: exercise.reps ?? null,
      exerciseName: exercise.name || "",
      athleteWeight: setRow.weight,
      athleteReps: setRow.reps,
      athleteRpe: setRow.rpe,
      athleteRowExists,
    });

    if (!metrics.isActive) return;

    const sbdLift = classifySbdLift(exercise.name || "");

    rows.push({
      athleteId: block.athlete_id,
      blockId: block.id,
      blockTitle: block.title || "Block",
      weekId: week.id,
      weekTitle: week.title || `Week ${week.week_number}`,
      weekNumber: week.week_number,
      weekKey: `${block.id}:${week.id}`,
      weekStartDate,
      date,
      exerciseName: exercise.name || "Oefening",
      reps: metrics.reps,
      weight: metrics.weight,
      rpe: metrics.rpe,
      e1rm: metrics.e1rm,
      tonnage: metrics.tonnage,
      sbdLift,
      intensityPct: null,
    });
  }

  for (const setRow of dedupedAthleteSets) {
    const exercise = input.exerciseById[setRow.program_exercise_id];
    if (!exercise) continue;
    appendSetRow(exercise, setRow, true);
  }

  // Program-only prescriptions (no athlete_exercise_sets) are excluded — see
  // isCanonicalSetActive. Planned volume uses buildPrescribedVolumeChart instead.

  // Single intensity contract for all Statistics chart consumers.
  return applyOneRmInEffectIntensityToRows(rows);
}

export function buildStatisticsBwRows(input: {
  checkins: Array<{
    program_day_id: string;
    athlete_id: string;
    bw: string | null;
  }>;
  dayById: Record<string, { id: string; program_week_id: string; day_number: number }>;
  weekById: Record<
    string,
    { id: string; program_block_id: string; title: string | null; week_number: number }
  >;
  blockById: Record<
    string,
    { id: string; athlete_id: string | null; title: string | null; start_date: string | null }
  >;
}): StatisticsBwRow[] {
  const rows: StatisticsBwRow[] = [];

  for (const checkin of input.checkins) {
    const day = input.dayById[checkin.program_day_id];
    const week = day ? input.weekById[day.program_week_id] : null;
    const block = week ? input.blockById[week.program_block_id] : null;
    const bw = parseNumber(checkin.bw);

    if (!day || !week || !block?.athlete_id || !block.start_date || bw === null) {
      continue;
    }

    if (checkin.athlete_id !== block.athlete_id) continue;

    const date = addDays(
      block.start_date,
      (week.week_number - 1) * 7 + (day.day_number - 1),
    );
    if (!date) continue;

    const weekStartDate =
      addDays(block.start_date, (week.week_number - 1) * 7) || date;

    rows.push({
      athleteId: block.athlete_id,
      blockId: block.id,
      blockTitle: block.title || "Block",
      weekId: week.id,
      weekTitle: week.title || `Week ${week.week_number}`,
      weekNumber: week.week_number,
      weekKey: `${block.id}:${week.id}`,
      weekStartDate,
      date,
      bw,
    });
  }

  return rows;
}

export function buildStatisticsFatigueRows(input: {
  checkins: Array<{
    program_day_id: string;
    athlete_id: string;
    fatigue: number | null;
  }>;
  dayById: Record<string, { id: string; program_week_id: string; day_number: number }>;
  weekById: Record<
    string,
    { id: string; program_block_id: string; title: string | null; week_number: number }
  >;
  blockById: Record<
    string,
    { id: string; athlete_id: string | null; title: string | null; start_date: string | null }
  >;
}): StatisticsFatigueRow[] {
  const rows: StatisticsFatigueRow[] = [];

  for (const checkin of input.checkins) {
    const day = input.dayById[checkin.program_day_id];
    const week = day ? input.weekById[day.program_week_id] : null;
    const block = week ? input.blockById[week.program_block_id] : null;

    if (
      !day ||
      !week ||
      !block?.athlete_id ||
      !block.start_date ||
      checkin.fatigue === null
    ) {
      continue;
    }

    if (checkin.athlete_id !== block.athlete_id) continue;

    const date = addDays(
      block.start_date,
      (week.week_number - 1) * 7 + (day.day_number - 1),
    );
    if (!date) continue;

    const weekStartDate =
      addDays(block.start_date, (week.week_number - 1) * 7) || date;

    rows.push({
      athleteId: block.athlete_id,
      blockId: block.id,
      blockTitle: block.title || "Block",
      weekId: week.id,
      weekTitle: week.title || `Week ${week.week_number}`,
      weekNumber: week.week_number,
      weekKey: `${block.id}:${week.id}`,
      weekStartDate,
      date,
      fatigue: checkin.fatigue,
    });
  }

  return rows;
}

export function buildStatisticsRecoveryRows(input: {
  checkins: Array<{
    program_day_id: string;
    athlete_id: string;
    recovery: number | null;
  }>;
  dayById: Record<string, { id: string; program_week_id: string; day_number: number }>;
  weekById: Record<
    string,
    { id: string; program_block_id: string; title: string | null; week_number: number }
  >;
  blockById: Record<
    string,
    { id: string; athlete_id: string | null; title: string | null; start_date: string | null }
  >;
}): StatisticsRecoveryRow[] {
  const rows: StatisticsRecoveryRow[] = [];

  for (const checkin of input.checkins) {
    const day = input.dayById[checkin.program_day_id];
    const week = day ? input.weekById[day.program_week_id] : null;
    const block = week ? input.blockById[week.program_block_id] : null;

    if (
      !day ||
      !week ||
      !block?.athlete_id ||
      !block.start_date ||
      checkin.recovery === null
    ) {
      continue;
    }

    if (checkin.athlete_id !== block.athlete_id) continue;

    const date = addDays(
      block.start_date,
      (week.week_number - 1) * 7 + (day.day_number - 1),
    );
    if (!date) continue;

    const weekStartDate =
      addDays(block.start_date, (week.week_number - 1) * 7) || date;

    rows.push({
      athleteId: block.athlete_id,
      blockId: block.id,
      blockTitle: block.title || "Block",
      weekId: week.id,
      weekTitle: week.title || `Week ${week.week_number}`,
      weekNumber: week.week_number,
      weekKey: `${block.id}:${week.id}`,
      weekStartDate,
      date,
      recovery: checkin.recovery,
    });
  }

  return rows;
}

export function buildCheckinWeeklyChart<
  T extends {
    athleteId: string;
    blockId: string;
    blockTitle: string;
    weekId: string;
    weekTitle: string;
    weekNumber: number;
    weekKey: string;
    weekStartDate: string;
    date: string;
  },
>(
  rows: T[],
  getValue: (row: T) => number,
  mode: import("@/lib/statisticsE1rm").E1rmChartMode,
  range: DateRange = EMPTY_DATE_RANGE,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(rows, range);

  if (mode === "raw") {
    return sortWeekPoints(
      filtered.map((row) =>
        finalizeWeekPoint({
          weekNumber: row.weekNumber,
          blockTitle: row.blockTitle,
          blockId: row.blockId,
          weekKey: row.weekKey,
          weekStartDate: row.weekStartDate,
          date: row.date,
          value: getValue(row),
        }),
      ),
    );
  }

  const grouped = new Map<
    string,
    {
      weekKey: string;
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      values: number[];
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekKey: row.weekKey,
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        values: [],
      };

    existing.values.push(getValue(row));
    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) => {
      const value =
        mode === "weekly_best"
          ? item.values.length > 0
            ? Math.max(...item.values)
            : null
          : item.values.length > 0
            ? roundMetric(
                item.values.reduce((sum, current) => sum + current, 0) /
                  item.values.length,
              )
            : null;

      return finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekKey: item.weekKey,
        weekStartDate: item.weekStartDate,
        date: item.date,
        value,
      });
    }),
  );
}

export function buildStatisticsWeekOptions(
  rows: Array<{ weekKey: string; blockId: string; weekId: string; blockTitle: string; weekTitle: string; weekNumber: number; date: string }>,
): BwWeekOption[] {
  const grouped = new Map<string, typeof rows>();

  for (const row of rows) {
    const existing = grouped.get(row.weekKey) || [];
    existing.push(row);
    grouped.set(row.weekKey, existing);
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

export function formatStatisticsWeekLabel(week: BwWeekOption) {
  const start = formatShortDate(week.firstFilledDate);
  const end = formatShortDate(week.lastFilledDate);
  const dateRange = start === end ? start : `${start} – ${end}`;
  return `${week.blockTitle} · ${week.weekTitle} (${dateRange})`;
}

export function findStatisticsWeekOption(weekOptions: BwWeekOption[], weekId: string) {
  return weekOptions.find((option) => option.id === weekId);
}

export function resolveStatisticsDateRange(
  weekOptions: BwWeekOption[],
  beginWeekId: string,
  endWeekId: string,
  allStartDate: string,
  allEndDate: string,
): DateRange {
  if (!beginWeekId && !endWeekId) {
    return { startDate: allStartDate, endDate: allEndDate };
  }

  const beginWeek = beginWeekId
    ? findStatisticsWeekOption(weekOptions, beginWeekId)
    : undefined;
  const endWeek = endWeekId
    ? findStatisticsWeekOption(weekOptions, endWeekId)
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

export function filterRowsByDateRange<T extends { date: string }>(
  rows: T[],
  range: DateRange,
) {
  return rows.filter((row) => {
    if (range.startDate && row.date < range.startDate) return false;
    if (range.endDate && row.date > range.endDate) return false;
    return true;
  });
}

export function filterRowsByBlock<T extends { blockId: string }>(
  rows: T[],
  blockId: string,
) {
  if (!blockId) return rows;
  return rows.filter((row) => row.blockId === blockId);
}

function sortWeekPoints<T extends { weekStartDate?: string; date: string; weekNumber: number }>(
  points: T[],
) {
  return [...points].sort((a, b) => {
    const aKey = a.weekStartDate || a.date;
    const bKey = b.weekStartDate || b.date;
    const dateCompare = aKey.localeCompare(bKey);
    if (dateCompare !== 0) return dateCompare;
    return a.weekNumber - b.weekNumber;
  });
}

function mergeWeekChartDomains<T extends WeekChartPoint>(...domains: T[][]): T[] {
  const byWeek = new Map<string, T>();

  for (const domain of domains) {
    for (const point of domain) {
      if (!byWeek.has(point.weekKey)) {
        byWeek.set(point.weekKey, point);
      }
    }
  }

  return sortWeekPoints(Array.from(byWeek.values()));
}

function buildLiftActivityWeekDomain(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange,
  variantFilter: LiftVariantFilter,
): LiftRpePoint[] {
  const filtered = filterRowsByDateRange(rows, range);
  const byWeek = new Map<string, LiftRpePoint>();

  for (const row of filtered) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;

    if (!byWeek.has(row.weekKey)) {
      byWeek.set(
        row.weekKey,
        finalizeWeekPoint({
          ...weekGroupSeedFromRow(row),
          averageRpe: null,
          peakRpe: null,
        }),
      );
    }
  }

  return sortWeekPoints(Array.from(byWeek.values()));
}

function toLiftRpeDomainSlot(point: WeekChartPoint): LiftRpePoint {
  return {
    ...point,
    averageRpe: null,
    peakRpe: null,
  };
}

function alignLiftRpeSeriesToDomain(
  series: LiftRpePoint[],
  domain: LiftRpePoint[],
): LiftRpePoint[] {
  if (domain.length === 0) return series;

  const byWeek = new Map(series.map((point) => [point.weekKey, point]));

  return domain.map((slot) => {
    const point = byWeek.get(slot.weekKey);
    if (!point) {
      return { ...slot, averageRpe: null, peakRpe: null };
    }

    return {
      ...point,
      weekKey: slot.weekKey,
      weekNumber: slot.weekNumber,
      blockId: slot.blockId,
      blockTitle: slot.blockTitle,
      shortBlockLabel: slot.shortBlockLabel,
      weekStartDate: slot.weekStartDate,
      weekLabel: slot.weekLabel,
      label: slot.label,
    };
  });
}

function liftRpePointHasValue(point: LiftRpePoint) {
  return (
    (typeof point.averageRpe === "number" && point.averageRpe > 0) ||
    (typeof point.peakRpe === "number" && point.peakRpe > 0)
  );
}

/**
 * Trim leading/trailing RPE-null weeks (same idea as e1RM trim). Prefer passing
 * the trimmed single-lift e1RM series as `sharedDomain` so both charts share an axis.
 */
export function trimLiftRpeSeriesToPlottedRange(
  series: LiftRpePoint[],
): LiftRpePoint[] {
  let first = -1;
  let last = -1;

  for (let index = 0; index < series.length; index += 1) {
    if (!liftRpePointHasValue(series[index]!)) continue;
    if (first < 0) first = index;
    last = index;
  }

  if (first < 0) return series;
  return series.slice(first, last + 1);
}

export function formatChartAxisDate(dateString: string) {
  if (!dateString) return "";

  const [year, month, day] = dateString.split("-").map(Number);
  if (!year || !month || !day) return "";

  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return "";

  const monthLabel = date
    .toLocaleDateString("nl-NL", { month: "short" })
    .replace(/\./g, "")
    .trim();

  return `${date.getDate()} ${monthLabel}`;
}

function formatShortBlockLabel(blockTitle: string) {
  const match = blockTitle.match(/^Block\s*\d+/i);
  if (match) {
    return match[0].replace(/\s+/g, " ");
  }

  const beforeDash = blockTitle.split("—")[0]?.trim();
  return beforeDash || blockTitle;
}

function finalizeWeekPoint<T extends {
  weekNumber: number;
  blockTitle: string;
  blockId: string;
  weekStartDate?: string;
  date: string;
  label?: string;
  weekKey?: string;
}>(item: T): T & WeekChartPoint {
  const weekStartDate = item.weekStartDate || item.date;

  return {
    ...item,
    weekStartDate,
    label: item.label || weekLabel(item.blockTitle, item.weekNumber),
    weekLabel: `W${item.weekNumber}`,
    weekKey: item.weekKey || `${item.blockId}:W${item.weekNumber}`,
    shortBlockLabel: formatShortBlockLabel(item.blockTitle),
  };
}

function weekLabel(blockTitle: string, weekNumber: number) {
  return `${formatShortBlockLabel(blockTitle)} · Week ${weekNumber}`;
}

/** Canonical week bucket seed — preserves program `weekKey` for chart points. */
function weekGroupSeedFromRow(row: StatisticsSetRow) {
  return {
    weekKey: row.weekKey,
    weekNumber: row.weekNumber,
    blockTitle: row.blockTitle,
    blockId: row.blockId,
    weekStartDate: row.weekStartDate,
    date: row.date,
  };
}

export function buildCombinedE1rmChart(
  rows: StatisticsSetRow[],
  range: DateRange,
): CombinedE1rmPoint[] {
  const filtered = filterRowsByDateRange(rows, range);
  const grouped = new Map<
    string,
      {
        weekNumber: number;
        blockTitle: string;
        blockId: string;
        weekStartDate: string;
        date: string;
        squatValues: number[];
        benchValues: number[];
        deadliftValues: number[];
      }
  >();

  for (const row of filtered) {
    if (row.e1rm === null || !row.sbdLift) continue;

    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        squatValues: [],
        benchValues: [],
        deadliftValues: [],
      };

    if (row.sbdLift === "squat") existing.squatValues.push(row.e1rm);
    if (row.sbdLift === "bench") existing.benchValues.push(row.e1rm);
    if (row.sbdLift === "deadlift") existing.deadliftValues.push(row.e1rm);

    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        squat:
          item.squatValues.length > 0 ? Math.max(...item.squatValues) : null,
        bench:
          item.benchValues.length > 0 ? Math.max(...item.benchValues) : null,
        deadlift:
          item.deadliftValues.length > 0 ? Math.max(...item.deadliftValues) : null,
      }),
    ),
  );
}

export const EMPTY_DATE_RANGE: DateRange = { startDate: "", endDate: "" };

export function buildLiftE1rmChart(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(
    rows.filter((row) => row.sbdLift === lift && row.e1rm !== null),
    range,
  );

  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      values: number[];
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        values: [],
      };

    existing.values.push(row.e1rm as number);
    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        value: item.values.length > 0 ? Math.max(...item.values) : null,
      }),
    ),
  );
}

export function buildBwWeeklyChart(
  rows: StatisticsBwRow[],
  range: DateRange,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(rows, range);
  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      values: number[];
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        values: [],
      };

    existing.values.push(row.bw);
    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        value:
          item.values.length > 0
            ? roundMetric(
                item.values.reduce((sum, value) => sum + value, 0) /
                  item.values.length,
              )
            : null,
      }),
    ),
  );
}

export function getProgramExerciseNames(rows: StatisticsSetRow[]) {
  return Array.from(new Set(rows.map((row) => row.exerciseName))).sort((a, b) =>
    a.localeCompare(b, "nl"),
  );
}

export function getAccessoryExerciseNames(rows: StatisticsSetRow[]) {
  const accessories = getProgramExerciseNames(rows).filter(
    (name) => classifySbdLift(name) === null,
  );
  return accessories.length > 0 ? accessories : getProgramExerciseNames(rows);
}

export function buildExerciseTonnageChart(
  rows: StatisticsSetRow[],
  exerciseName: string,
  range: DateRange,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(
    rows.filter(
      (row) =>
        row.exerciseName === exerciseName &&
        row.weight !== null &&
        row.reps !== null,
    ),
    range,
  );

  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      value: number;
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        value: 0,
      };

    const setTonnage =
      row.tonnage ??
      ((row.weight as number) * (row.reps as number));
    existing.value += setTonnage;
    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        value: Math.round(item.value),
      }),
    ),
  );
}

export function buildExerciseVolumeChart(
  rows: StatisticsSetRow[],
  exerciseName: string,
  range: DateRange,
  type: "sets" | "reps",
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(
    rows.filter((row) => row.exerciseName === exerciseName),
    range,
  );

  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      value: number;
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        value: 0,
      };

    if (type === "sets") {
      existing.value += 1;
    } else if (row.reps !== null) {
      existing.value += row.reps;
    }

    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        ...item,
        value: item.value,
      }),
    ),
  );
}

export function buildWeeklyIntensityChart(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange,
  mode: "average" | "peak",
): IntensityPoint[] {
  const filtered = filterRowsByDateRange(
    rows.filter((row) => row.sbdLift === lift),
    range,
  );

  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      rpes: number[];
      intensities: number[];
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        rpes: [],
        intensities: [],
      };

    if (row.rpe !== null) existing.rpes.push(row.rpe);
    if (row.intensityPct !== null) existing.intensities.push(row.intensityPct);

    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        rpe:
          mode === "average"
            ? average(item.rpes)
            : item.rpes.length > 0
              ? Math.max(...item.rpes)
              : null,
        intensityPct:
          mode === "average"
            ? average(item.intensities)
            : item.intensities.length > 0
              ? Math.max(...item.intensities)
              : null,
      }),
    ),
  );
}

export function buildLoadProgressionChart(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(
    rows.filter((row) => row.sbdLift === lift && row.weight !== null),
    range,
  );

  const grouped = new Map<
    string,
    {
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      values: number[];
    }
  >();

  for (const row of filtered) {
    const existing =
      grouped.get(row.weekKey) ||
      {
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        values: [],
      };

    if (row.weight !== null) existing.values.push(row.weight);
    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values()).map((item) =>
      finalizeWeekPoint({
        weekNumber: item.weekNumber,
        blockTitle: item.blockTitle,
        blockId: item.blockId,
        weekStartDate: item.weekStartDate,
        date: item.date,
        value: item.values.length > 0 ? Math.max(...item.values) : null,
      }),
    ),
  );
}

export function buildTonnageChart(
  volumeRows: WeeklyVolumeRow[],
  lift: SbdLift,
  range: DateRange,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(volumeRows, range).filter(
    (row) => row[lift].sets > 0 || row[lift].tonnage > 0,
  );

  return sortWeekPoints(
    filtered.map((row) =>
      finalizeWeekPoint({
        weekNumber: row.weekNumber,
        blockTitle: row.blockTitle,
        blockId: row.blockId,
        weekStartDate: row.weekStartDate,
        date: row.date,
        value: Math.round(row[lift].tonnage),
      }),
    ),
  );
}

/**
 * Per-lift weekly tonnage from statistics set rows — full SBD family for that
 * lift (all variants by default). Not gated by the e1RM Primary/… menu.
 * No RPE reliability gate.
 */
export function buildTonnageChartFromSetRows(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange = EMPTY_DATE_RANGE,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): SingleValuePoint[] {
  const filtered = filterRowsByDateRange(rows, range);
  const grouped = new Map<
    string,
    {
      weekKey: string;
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      tonnage: number;
      sets: number;
    }
  >();

  for (const row of filtered) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;

    const existing =
      grouped.get(row.weekKey) ||
      ({
        ...weekGroupSeedFromRow(row),
        tonnage: 0,
        sets: 0,
      });

    existing.sets += 1;
    const setTonnage =
      row.tonnage ??
      (row.weight !== null &&
      row.reps !== null &&
      row.weight > 0 &&
      row.reps > 0
        ? row.weight * row.reps
        : null);
    if (setTonnage !== null) {
      existing.tonnage += setTonnage;
    }
    if (row.date < existing.date) existing.date = row.date;

    grouped.set(row.weekKey, existing);
  }

  return sortWeekPoints(
    Array.from(grouped.values())
      .filter((item) => item.sets > 0 || item.tonnage > 0)
      .map((item) =>
        finalizeWeekPoint({
          ...item,
          value: Math.round(item.tonnage),
        }),
      ),
  );
}

/**
 * Derive WeeklyVolumeRow[] from canonical StatisticsSetRow[] so KPIs / chat
 * volume / landmarks share the same weight×reps numbers as charts.
 */
export function aggregateWeeklySbdVolumeFromSetRows(
  rows: StatisticsSetRow[],
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): WeeklyVolumeRow[] {
  const volumeByWeek = new Map<string, WeeklyVolumeRow>();

  const emptyLift = (): WeeklyVolumeRow["squat"] => ({
    sets: 0,
    reps: 0,
    tonnage: 0,
  });

  for (const row of rows) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;

    const lift = classification.lift;
    const existing =
      volumeByWeek.get(row.weekKey) ||
      ({
        id: row.weekKey,
        date: row.date,
        weekStartDate: row.weekStartDate,
        blockId: row.blockId,
        blockTitle: row.blockTitle,
        weekId: row.weekId,
        weekTitle: row.weekTitle,
        weekNumber: row.weekNumber,
        squat: emptyLift(),
        bench: emptyLift(),
        deadlift: emptyLift(),
      } satisfies WeeklyVolumeRow);

    existing[lift].sets += 1;
    if (row.reps !== null && row.reps > 0) {
      existing[lift].reps += row.reps;
    }
    const setTonnage =
      row.tonnage ??
      (row.weight !== null &&
      row.reps !== null &&
      row.weight > 0 &&
      row.reps > 0
        ? row.weight * row.reps
        : null);
    if (setTonnage !== null) {
      existing[lift].tonnage += setTonnage;
    }
    if (row.date < existing.date) existing.date = row.date;

    volumeByWeek.set(row.weekKey, existing);
  }

  return Array.from(volumeByWeek.values())
    .filter(
      (row) =>
        row.squat.sets + row.bench.sets + row.deadlift.sets > 0 ||
        row.squat.reps + row.bench.reps + row.deadlift.reps > 0,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Weekly average + peak athlete RPE for a lift family (all variants).
 * Prescribed RPE is never used — only logged athlete RPE on StatisticsSetRow.
 * Weeks with lift-family sets but no athlete RPE → null gaps.
 */
export function buildLiftRpeChart(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange = EMPTY_DATE_RANGE,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
  sharedDomain?: WeekChartPoint[],
): LiftRpePoint[] {
  const filtered = filterRowsByDateRange(rows, range);
  const grouped = new Map<
    string,
    ReturnType<typeof weekGroupSeedFromRow> & {
      rpes: number[];
      sets: number;
    }
  >();

  for (const row of filtered) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;

    const existing =
      grouped.get(row.weekKey) ||
      ({
        ...weekGroupSeedFromRow(row),
        rpes: [],
        sets: 0,
      });

    existing.sets += 1;
    if (row.rpe !== null && row.rpe >= 0 && row.rpe <= 10) {
      existing.rpes.push(row.rpe);
    }
    if (row.date < existing.date) existing.date = row.date;
    grouped.set(row.weekKey, existing);
  }

  const weeklyPoints = sortWeekPoints(
    Array.from(grouped.values())
      .filter((item) => item.sets > 0)
      .map((item) =>
        finalizeWeekPoint({
          ...item,
          averageRpe: average(item.rpes),
          peakRpe: item.rpes.length > 0 ? Math.max(...item.rpes) : null,
        }),
      ),
  );

  const activityDomain = buildLiftActivityWeekDomain(
    rows,
    lift,
    range,
    variantFilter,
  );
  const sharedSlots = (sharedDomain ?? []).map(toLiftRpeDomainSlot);
  const domain =
    sharedSlots.length > 0
      ? sharedSlots
      : mergeWeekChartDomains(
          activityDomain,
          buildSharedE1rmWeekDomain(rows, variantFilter, { lift }).map(
            toLiftRpeDomainSlot,
          ),
        );

  return alignLiftRpeSeriesToDomain(weeklyPoints, domain);
}

/**
 * Running "1RM in effect" per week: best reliable e1RM seen so far for the
 * lift family (all variants), carried forward when a week has no estimate.
 */
export function buildOneRmInEffectByWeek(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): Map<string, number> {
  const weeklyBest = new Map<
    string,
    { weekStartDate: string; weekKey: string; best: number }
  >();

  for (const row of rows) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;
    if (row.e1rm === null || row.e1rm <= 0) continue;
    // Athlete RPE gate only when present — blank RPE still contributes e1RM.
    if (row.rpe !== null && row.rpe < 6) continue;
    if (row.weight === null || row.weight <= 0) continue;
    if (row.reps === null || row.reps <= 0) continue;

    const existing = weeklyBest.get(row.weekKey);
    if (!existing || row.e1rm > existing.best) {
      weeklyBest.set(row.weekKey, {
        weekStartDate: row.weekStartDate,
        weekKey: row.weekKey,
        best: row.e1rm,
      });
    }
  }

  const ordered = Array.from(weeklyBest.values()).sort((a, b) => {
    const dateCompare = a.weekStartDate.localeCompare(b.weekStartDate);
    if (dateCompare !== 0) return dateCompare;
    return a.weekKey.localeCompare(b.weekKey);
  });

  const inEffect = new Map<string, number>();
  let running: number | null = null;
  for (const week of ordered) {
    running = running === null ? week.best : Math.max(running, week.best);
    inEffect.set(week.weekKey, running);
  }

  return inEffect;
}

function finalizeDistributionBuckets(
  definitions: ReadonlyArray<{ id: string; label: string }>,
  counts: Map<string, number>,
): DistributionBucket[] {
  const total = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
  return definitions.map((bucket) => {
    const count = counts.get(bucket.id) || 0;
    return {
      id: bucket.id,
      label: bucket.label,
      count,
      percent: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });
}

/**
 * % of logged sets by intensity vs 1RM-in-effect-then (running best e1RM).
 * Falls back to the set's own e1RM when no prior/week estimate exists.
 */
export function buildLiftIntensityDistribution(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange = EMPTY_DATE_RANGE,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): DistributionBucket[] {
  const filtered = filterRowsByDateRange(rows, range);
  const oneRmByWeek = buildOneRmInEffectByWeek(filtered, lift, variantFilter);
  const counts = new Map<string, number>();
  for (const bucket of INTENSITY_DISTRIBUTION_BUCKETS) {
    counts.set(bucket.id, 0);
  }

  // Chronological fill so early weeks without a weekly best can still use
  // set e1RM, while later weeks prefer the running 1RM-in-effect map.
  let runningOneRm: number | null = null;
  const chronological = [...filtered].sort((a, b) => {
    const dateCompare = a.weekStartDate.localeCompare(b.weekStartDate);
    if (dateCompare !== 0) return dateCompare;
    return a.date.localeCompare(b.date);
  });

  for (const row of chronological) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;
    if (row.weight === null || row.weight <= 0) continue;

    const weekOneRm = oneRmByWeek.get(row.weekKey) ?? null;
    if (weekOneRm !== null) {
      runningOneRm =
        runningOneRm === null ? weekOneRm : Math.max(runningOneRm, weekOneRm);
    }

    const oneRm =
      weekOneRm ??
      runningOneRm ??
      (row.e1rm !== null && row.e1rm > 0 ? row.e1rm : null);
    if (oneRm === null || oneRm <= 0) continue;

    const intensityPct = (row.weight / oneRm) * 100;
    const bucket = INTENSITY_DISTRIBUTION_BUCKETS.find(
      (item) => intensityPct >= item.min && intensityPct < item.max,
    );
    // 90%+ uses max Infinity — also catch exact boundary via last bucket.
    const matched =
      bucket ||
      (intensityPct >= 90
        ? INTENSITY_DISTRIBUTION_BUCKETS[INTENSITY_DISTRIBUTION_BUCKETS.length - 1]
        : null);
    if (!matched) continue;
    counts.set(matched.id, (counts.get(matched.id) || 0) + 1);
  }

  return finalizeDistributionBuckets(INTENSITY_DISTRIBUTION_BUCKETS, counts);
}

/** % of logged sets by athlete reps (8+ collapsed). */
export function buildLiftRepDistribution(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  range: DateRange = EMPTY_DATE_RANGE,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): DistributionBucket[] {
  const filtered = filterRowsByDateRange(rows, range);
  const counts = new Map<string, number>();
  for (const bucket of REP_DISTRIBUTION_BUCKETS) {
    counts.set(bucket.id, 0);
  }

  for (const row of filtered) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;
    if (row.reps === null || row.reps <= 0) continue;

    const reps = Math.round(row.reps);
    const bucket =
      REP_DISTRIBUTION_BUCKETS.find(
        (item) => reps >= item.min && reps <= item.max,
      ) ||
      (reps >= 8
        ? REP_DISTRIBUTION_BUCKETS[REP_DISTRIBUTION_BUCKETS.length - 1]
        : null);
    if (!bucket) continue;
    counts.set(bucket.id, (counts.get(bucket.id) || 0) + 1);
  }

  return finalizeDistributionBuckets(REP_DISTRIBUTION_BUCKETS, counts);
}

export function getLiftFromChartId(
  chartId: string,
): SbdLift | null {
  if (chartId.includes("squat")) return "squat";
  if (chartId.includes("bench")) return "bench";
  if (chartId.includes("deadlift")) return "deadlift";
  return null;
}

/**
 * Weekly prescribed volume from program exercises only (`sets` × `reps` fields).
 * Does not read athlete_exercise_sets. Same lift family filter as tonnage charts.
 */
export function buildPrescribedVolumeChart(
  input: StatisticsPrescriptionInput | null | undefined,
  lift: SbdLift,
  mode: PrescribedVolumeMode,
  range: DateRange = EMPTY_DATE_RANGE,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
): SingleValuePoint[] {
  if (!input?.athleteId) return [];

  const grouped = new Map<
    string,
    {
      weekKey: string;
      weekNumber: number;
      blockTitle: string;
      blockId: string;
      weekStartDate: string;
      date: string;
      value: number;
    }
  >();

  for (const exercise of Object.values(input.exerciseById)) {
    const exerciseName = exercise.name?.trim() || "";
    if (!exerciseName) continue;

    const classification = categorizeLift(exerciseName);
    if (!classification || classification.lift !== lift) continue;
    if (!matchesLiftVariantFilter(classification, variantFilter)) continue;

    const day = input.dayById[exercise.program_day_id];
    const week = day ? input.weekById[day.program_week_id] : null;
    const block = week ? input.blockById[week.program_block_id] : null;
    if (!day || !week || !block?.athlete_id || !block.start_date) continue;
    if (block.athlete_id !== input.athleteId) continue;

    const setCount = getProgramExerciseSetCount(exercise);
    if (setCount <= 0) continue;

    const repsPerSet = parseCoachPrescribedRepsPerSet(exercise);
    const contribution =
      mode === "sets"
        ? setCount
        : repsPerSet !== null
          ? setCount * repsPerSet
          : 0;

    if (contribution <= 0) continue;

    const weekStartDate =
      addDays(block.start_date, (week.week_number - 1) * 7) || block.start_date;
    const date = addDays(
      block.start_date,
      (week.week_number - 1) * 7 + (day.day_number - 1),
    );
    if (!date) continue;

    const weekKey = `${block.id}:${week.id}`;
    const existing =
      grouped.get(weekKey) ||
      ({
        weekKey,
        weekNumber: week.week_number,
        blockTitle: block.title || "Block",
        blockId: block.id,
        weekStartDate,
        date: weekStartDate,
        value: 0,
      } as const);

    const next = {
      ...existing,
      value: existing.value + contribution,
      date: date < existing.date ? date : existing.date,
    };
    grouped.set(weekKey, next);
  }

  const points = Array.from(grouped.values()).map((item) =>
    finalizeWeekPoint({
      ...item,
      value: Math.round(item.value),
    }),
  );

  return sortWeekPoints(
    filterRowsByDateRange(points, range).filter(
      (point) => typeof point.value === "number" && point.value > 0,
    ),
  );
}

export { formatLiftLabel, type SbdLift };
