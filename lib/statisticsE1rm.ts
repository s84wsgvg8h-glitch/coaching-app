import type { SbdLift } from "@/lib/chatVolumeData";
import { estimateE1rmFromSet } from "@/lib/exercisePrescription";
import {
  TONNAGE_LIFT_VARIANT_FILTER,
  type LiftVariantFilter,
} from "@/lib/statisticsLiftCatalog";
import {
  categorizeLift,
  matchesLiftVariantFilter,
} from "@/lib/statisticsLiftCatalog";
import type { StatisticsSetRow } from "@/lib/statisticsChartData";

export type E1rmChartMode = "weekly_best" | "weekly_average" | "raw";

export type E1rmSourceSet = {
  weight: number;
  reps: number;
  rpe: number | null;
  exerciseName: string;
  date: string;
};

export type E1rmWeekBucket = {
  weekKey: string;
  weekNumber: number;
  blockId: string;
  blockTitle: string;
  weekStartDate: string;
  date: string;
  values: number[];
  sources: E1rmSourceSet[];
};

export type E1rmChartPoint = {
  weekKey: string;
  weekNumber: number;
  blockId: string;
  blockTitle: string;
  shortBlockLabel: string;
  weekStartDate: string;
  date: string;
  weekLabel: string;
  label: string;
  value: number | null;
  sourceSet: E1rmSourceSet | null;
  squat?: number | null;
  bench?: number | null;
  deadlift?: number | null;
  squatSource?: E1rmSourceSet | null;
  benchSource?: E1rmSourceSet | null;
  deadliftSource?: E1rmSourceSet | null;
};

export function formatKg(value: number | null | undefined) {
  if (value === null || value === undefined) return "-";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded} kg`;
}

export function formatPercent(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${Math.round(value)}%`;
}

export function formatSourceSet(source: E1rmSourceSet | null | undefined) {
  if (!source) return "";
  const rpe = source.rpe !== null ? ` @ RPE ${source.rpe}` : "";
  return `${source.weight} × ${source.reps}${rpe}`;
}

export function isReliableE1rmSet(row: StatisticsSetRow) {
  if (row.weight === null || row.weight <= 0) return false;
  if (row.reps === null || row.reps <= 0) return false;
  if (row.e1rm === null || row.e1rm <= 0) return false;
  if (row.rpe !== null && row.rpe < 6) return false;
  return true;
}

/** Any set with parseable weight/reps and a positive e1RM (charts / weekly max). */
export function isPlottableE1rmSet(row: StatisticsSetRow) {
  if (row.weight === null || row.weight <= 0) return false;
  if (row.reps === null || row.reps <= 0) return false;
  if (row.e1rm === null || row.e1rm <= 0) return false;
  return true;
}

function formatShortBlockLabel(blockTitle: string) {
  const match = blockTitle.match(/^Block\s*\d+/i);
  if (match) return match[0].replace(/\s+/g, " ");
  const beforeDash = blockTitle.split("—")[0]?.trim();
  return beforeDash || blockTitle;
}

function weekAxisLabel(weekNumber: number) {
  return `W${weekNumber}`;
}

function roundMetric(value: number) {
  return Math.round(value * 10) / 10;
}

function average(values: number[]) {
  if (values.length === 0) return null;
  return roundMetric(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function pickBestSource(sources: E1rmSourceSet[], bestValue: number | null) {
  if (!sources.length || bestValue === null) return null;
  return (
    sources.find((source) => {
      const e1rm = estimateE1rmFromSet(source.weight, source.reps, source.rpe);
      return e1rm !== null && Math.abs(e1rm - bestValue) < 0.05;
    }) || sources[sources.length - 1]!
  );
}

function filterOutlierValues(values: number[]) {
  if (values.length < 3) return values;
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
  return values.filter((value) => value >= avg * 0.6);
}

export function filterE1rmRows(
  rows: StatisticsSetRow[],
  options?: {
    lift?: SbdLift;
    variantFilter?: LiftVariantFilter;
  },
) {
  return rows.filter((row) => {
    if (!isPlottableE1rmSet(row)) return false;

    const classification = categorizeLift(row.exerciseName);
    if (!classification) return false;

    if (options?.lift && classification.lift !== options.lift) return false;

    if (
      options?.variantFilter &&
      !matchesLiftVariantFilter(classification, options.variantFilter)
    ) {
      return false;
    }

    return true;
  });
}

function groupByProgramWeek(
  rows: StatisticsSetRow[],
  options?: {
    lift?: SbdLift;
    variantFilter?: LiftVariantFilter;
  },
) {
  const filtered = filterE1rmRows(rows, options);
  const grouped = new Map<string, E1rmWeekBucket>();

  for (const row of filtered) {
    const classification = categorizeLift(row.exerciseName);
    if (!classification) continue;
    if (options?.lift && classification.lift !== options.lift) continue;

    const existing =
      grouped.get(row.weekKey) ||
      ({
        weekKey: row.weekKey,
        weekNumber: row.weekNumber,
        blockId: row.blockId,
        blockTitle: row.blockTitle,
        weekStartDate: row.weekStartDate,
        date: row.date,
        values: [],
        sources: [],
      } satisfies E1rmWeekBucket);

    existing.values.push(row.e1rm as number);
    existing.sources.push({
      weight: row.weight as number,
      reps: row.reps as number,
      rpe: row.rpe,
      exerciseName: row.exerciseName,
      date: row.date,
    });

    grouped.set(row.weekKey, existing);
  }

  return Array.from(grouped.values()).sort((a, b) => {
    const dateCompare = a.weekStartDate.localeCompare(b.weekStartDate);
    if (dateCompare !== 0) return dateCompare;
    return a.weekNumber - b.weekNumber;
  });
}

/**
 * Weekly aggregation:
 * - weekly_average → arithmetic mean of every reliable set e1RM that week
 *   (all days / variants in the bucket). Outlier filter is NOT applied so a
 *   single heavy set cannot collapse the week to “max-looking” average.
 * - weekly_best / raw callers → max after light low-outlier filtering
 */
function aggregateWeekValue(bucket: E1rmWeekBucket, mode: E1rmChartMode) {
  if (mode === "weekly_average") {
    return average(bucket.values);
  }

  const values = filterOutlierValues(bucket.values);
  if (values.length === 0) return null;
  return Math.max(...values);
}

function finalizePoint(
  bucket: E1rmWeekBucket,
  value: number | null,
  sourceSet: E1rmSourceSet | null,
): E1rmChartPoint {
  return {
    weekKey: bucket.weekKey,
    weekNumber: bucket.weekNumber,
    blockId: bucket.blockId,
    blockTitle: bucket.blockTitle,
    shortBlockLabel: formatShortBlockLabel(bucket.blockTitle),
    weekStartDate: bucket.weekStartDate,
    date: bucket.date,
    weekLabel: weekAxisLabel(bucket.weekNumber),
    label: `${formatShortBlockLabel(bucket.blockTitle)} · Week ${bucket.weekNumber}`,
    value,
    sourceSet,
  };
}

function emptyDomainPoint(bucket: E1rmWeekBucket): E1rmChartPoint {
  return finalizePoint(bucket, null, null);
}

function sortWeekBuckets(a: E1rmWeekBucket, b: E1rmWeekBucket) {
  const dateCompare = a.weekStartDate.localeCompare(b.weekStartDate);
  if (dateCompare !== 0) return dateCompare;
  return a.weekNumber - b.weekNumber;
}

/**
 * Shared chronological week/block axis for an athlete: union of program weeks
 * that have plottable e1RM data for the selected lift(s).
 *
 * - Combined S/B/D charts: omit `options.lift` (union of all three).
 * - Single-lift charts: pass `options.lift` so bench-only weeks do not insert
 *   null squat gaps (avoids misleading diagonal “cliffs” with connectNulls).
 */
export function buildSharedE1rmWeekDomain(
  rows: StatisticsSetRow[],
  variantFilters:
    | LiftVariantFilter
    | Record<SbdLift, LiftVariantFilter> = TONNAGE_LIFT_VARIANT_FILTER,
  options?: { lift?: SbdLift },
): E1rmChartPoint[] {
  const lifts: SbdLift[] = options?.lift
    ? [options.lift]
    : ["squat", "bench", "deadlift"];
  const weekMap = new Map<string, E1rmWeekBucket>();

  for (const lift of lifts) {
    const variantFilter =
      typeof variantFilters === "string" ? variantFilters : variantFilters[lift];

    for (const bucket of groupByProgramWeek(rows, { lift, variantFilter })) {
      if (!weekMap.has(bucket.weekKey)) {
        weekMap.set(bucket.weekKey, {
          weekKey: bucket.weekKey,
          weekNumber: bucket.weekNumber,
          blockId: bucket.blockId,
          blockTitle: bucket.blockTitle,
          weekStartDate: bucket.weekStartDate,
          date: bucket.date,
          values: [],
          sources: [],
        });
      }
    }
  }

  return Array.from(weekMap.values())
    .sort(sortWeekBuckets)
    .map(emptyDomainPoint);
}

export function alignE1rmSeriesToDomain(
  series: E1rmChartPoint[],
  domain: E1rmChartPoint[],
): E1rmChartPoint[] {
  if (domain.length === 0) return series;

  const byWeek = new Map(series.map((point) => [point.weekKey, point]));

  return domain.map((slot) => {
    const point = byWeek.get(slot.weekKey);
    if (!point) {
      return {
        ...slot,
        value: null,
        sourceSet: null,
        squat: null,
        bench: null,
        deadlift: null,
        squatSource: null,
        benchSource: null,
        deadliftSource: null,
      };
    }

    return {
      ...slot,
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

function pointHasPlottedValue(
  point: E1rmChartPoint,
  keys: Array<"value" | "squat" | "bench" | "deadlift">,
) {
  return keys.some((key) => typeof point[key] === "number");
}

/**
 * Trim leading/trailing null-only weeks so a single-lift chart fills the plot.
 *
 * Product choice: shared S/B/D domain is used for alignment (internal null gaps
 * stay, so mid-block weeks without this lift still appear). Combined / all-lifts
 * charts keep the full shared domain. Single-lift cards + KPI sparklines trim to
 * first→last week with a value for that series so the line uses the full width
 * instead of leaving empty Block N trailing space.
 */
export function trimE1rmSeriesToPlottedRange(
  series: E1rmChartPoint[],
  valueKeys: Array<"value" | "squat" | "bench" | "deadlift"> = ["value"],
): E1rmChartPoint[] {
  let first = -1;
  let last = -1;

  for (let index = 0; index < series.length; index++) {
    if (!pointHasPlottedValue(series[index]!, valueKeys)) continue;
    if (first < 0) first = index;
    last = index;
  }

  if (first < 0) return series;
  return series.slice(first, last + 1);
}

export function buildWeeklyE1rmSeries(
  rows: StatisticsSetRow[],
  lift: SbdLift,
  mode: E1rmChartMode,
  variantFilter: LiftVariantFilter = TONNAGE_LIFT_VARIANT_FILTER,
  sharedDomain?: E1rmChartPoint[],
): E1rmChartPoint[] {
  // Default / product path: full SBD family (same breadth as tonnage).
  const buckets = groupByProgramWeek(rows, { lift, variantFilter });

  if (mode === "raw") {
    const rawPoints: E1rmChartPoint[] = [];

    for (const row of filterE1rmRows(rows, { lift, variantFilter })) {
      rawPoints.push({
        weekKey: `${row.weekKey}:${row.date}:${row.exerciseName}`,
        weekNumber: row.weekNumber,
        blockId: row.blockId,
        blockTitle: row.blockTitle,
        shortBlockLabel: formatShortBlockLabel(row.blockTitle),
        weekStartDate: row.weekStartDate,
        date: row.date,
        weekLabel: weekAxisLabel(row.weekNumber),
        label: row.exerciseName,
        value: row.e1rm,
        sourceSet: {
          weight: row.weight as number,
          reps: row.reps as number,
          rpe: row.rpe,
          exerciseName: row.exerciseName,
          date: row.date,
        },
      });
    }

    return rawPoints.sort((a, b) => a.date.localeCompare(b.date));
  }

  const weeklyPoints = buckets.map((bucket) => {
    const value = aggregateWeekValue(bucket, mode);
    // Average is a week-level mean — do not attach a single “best” set (that
    // made tooltips / PR affordances look like weekly_best).
    const sourceSet =
      mode === "weekly_average"
        ? null
        : pickBestSource(bucket.sources, value);
    return finalizePoint(bucket, value, sourceSet);
  });

  const domain =
    sharedDomain ?? buildSharedE1rmWeekDomain(rows, variantFilter);

  return alignE1rmSeriesToDomain(weeklyPoints, domain);
}

export function buildCombinedWeeklyE1rmSeries(
  rows: StatisticsSetRow[],
  mode: E1rmChartMode,
  variantFilters:
    | LiftVariantFilter
    | Record<SbdLift, LiftVariantFilter> = TONNAGE_LIFT_VARIANT_FILTER,
): E1rmChartPoint[] {
  const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
  const domain = buildSharedE1rmWeekDomain(rows, variantFilters);
  const weekMap = new Map<string, E1rmChartPoint>(
    domain.map((point) => [
      point.weekKey,
      {
        ...point,
        value: null,
        sourceSet: null,
        squat: null,
        bench: null,
        deadlift: null,
        squatSource: null,
        benchSource: null,
        deadliftSource: null,
      } satisfies E1rmChartPoint,
    ]),
  );

  for (const lift of lifts) {
    const variantFilter =
      typeof variantFilters === "string" ? variantFilters : variantFilters[lift];
    // Pass domain so we don't re-pad; we merge lift values into the shared map.
    const series = buildWeeklyE1rmSeries(
      rows,
      lift,
      mode,
      variantFilter,
      domain,
    );

    for (const point of series) {
      const existing = weekMap.get(point.weekKey);
      if (!existing) continue;

      if (lift === "squat") {
        existing.squat = point.value;
        existing.squatSource = point.sourceSet;
      }
      if (lift === "bench") {
        existing.bench = point.value;
        existing.benchSource = point.sourceSet;
      }
      if (lift === "deadlift") {
        existing.deadlift = point.value;
        existing.deadliftSource = point.sourceSet;
      }
    }
  }

  return Array.from(weekMap.values());
}

export function getTrendDelta(values: number[], recentWeeks = 4) {
  if (values.length < recentWeeks + 1) return 0;

  const recent = values.slice(-recentWeeks);
  const previous = values.slice(-recentWeeks * 2, -recentWeeks);
  if (previous.length === 0) return 0;

  const recentAvg = recent.reduce((sum, v) => sum + v, 0) / recent.length;
  const previousAvg = previous.reduce((sum, v) => sum + v, 0) / previous.length;
  return roundMetric(recentAvg - previousAvg);
}

/**
 * Index of the max e1RM among plotted points (first peak on ties).
 * Used for the 🏆 PR badge — never the last non-null point.
 */
export function findE1rmPrIndex(
  points: Array<{ value?: number | null }>,
): number | undefined {
  let bestIndex: number | undefined;
  let bestValue = -Infinity;

  for (let index = 0; index < points.length; index++) {
    const value = points[index]?.value;
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    if (value > bestValue) {
      bestValue = value;
      bestIndex = index;
    }
  }

  return bestIndex;
}

export const E1RM_CHART_MODE_OPTIONS: Array<{
  value: E1rmChartMode;
  label: string;
}> = [
  { value: "weekly_best", label: "Hoogste" },
  { value: "weekly_average", label: "Gemiddelde" },
  { value: "raw", label: "Raw" },
];

const E1RM_MODE_STATUS_LABEL: Record<E1rmChartMode, string> = {
  weekly_best: "hoogste",
  weekly_average: "gemiddelde",
  raw: "raw",
};

/**
 * Compact chart status line: `{weergave} e1rm per week`
 * e.g. "hoogste e1rm per week" / "gemiddelde e1rm per week"
 */
export function formatE1rmChartStatusLine(mode: E1rmChartMode) {
  return `${E1RM_MODE_STATUS_LABEL[mode]} e1rm per week`;
}
