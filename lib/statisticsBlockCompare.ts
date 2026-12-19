import type {
  BlockMeta,
  StatisticsPeriodFilter,
} from "@/lib/statisticsChartFilters";
import type {
  DistributionBucket,
  LiftRpePoint,
  SingleValuePoint,
  WeekChartPoint,
} from "@/lib/statisticsChartData";
import type { E1rmChartPoint } from "@/lib/statisticsE1rm";

export const BLOCK_COMPARE_SERIES_COLOR = "#f97316";

export type BlockCompareLabels = {
  primary: string;
  compare: string;
};

export type DualWeekPoint = WeekChartPoint & {
  value: number | null;
  compareValue: number | null;
  seriesPrimaryLabel: string;
  seriesCompareLabel: string;
};

export type DualE1rmPoint = E1rmChartPoint & {
  compareValue: number | null;
  seriesPrimaryLabel: string;
  seriesCompareLabel: string;
};

export type DualRpePoint = WeekChartPoint & {
  averageRpe: number | null;
  peakRpe: number | null;
  compareAverageRpe: number | null;
  comparePeakRpe: number | null;
  seriesPrimaryLabel: string;
  seriesCompareLabel: string;
};

export type DualDistributionBucket = DistributionBucket & {
  comparePercent: number;
  compareCount: number;
  seriesPrimaryLabel: string;
  seriesCompareLabel: string;
};

export function comparePeriodForBlock(blockId: string): StatisticsPeriodFilter {
  return { preset: "custom", fromBlockId: blockId, toBlockId: blockId };
}

export function resolveCompareBlockTitle(
  blockMetas: BlockMeta[],
  blockId: string,
) {
  return blockMetas.find((block) => block.blockId === blockId)?.blockTitle ?? "Block";
}

function shortBlockLabel(blockTitle: string) {
  const match = blockTitle.match(/^Block\s*\d+/i);
  if (match) return match[0].replace(/\s+/g, " ");
  const beforeDash = blockTitle.split("—")[0]?.trim();
  return beforeDash || blockTitle;
}

function sortedChronologically<T extends WeekChartPoint>(series: T[]) {
  return [...series].sort((a, b) => {
    const dateCompare = a.weekStartDate.localeCompare(b.weekStartDate);
    if (dateCompare !== 0) return dateCompare;
    return a.weekNumber - b.weekNumber;
  });
}

function isSingleBlockSeries<T extends WeekChartPoint>(series: T[]) {
  if (series.length === 0) return true;
  const first = series[0]!.blockId;
  return series.every((point) => point.blockId === first);
}

/**
 * Map aligned week slots for block comparison.
 * Single-block series: key = program weekNumber (W1 vs W1).
 * Multi-block primary: key = chronological week index (1..n) within the filter.
 */
function weekSlotMap<T extends WeekChartPoint>(
  series: T[],
  hasPlottedWeek: (point: T) => boolean,
): Map<number, T> {
  const sorted = sortedChronologically(series);
  const useWeekNumber = isSingleBlockSeries(sorted);
  const slots = new Map<number, T>();

  if (useWeekNumber) {
    for (const point of sorted) {
      if (!hasPlottedWeek(point)) continue;
      slots.set(point.weekNumber, point);
    }
    return slots;
  }

  let index = 0;
  for (const point of sorted) {
    if (!hasPlottedWeek(point)) continue;
    index += 1;
    slots.set(index, point);
  }
  return slots;
}

function alignedWeekNumbers(
  primary: Map<number, WeekChartPoint>,
  compare: Map<number, WeekChartPoint>,
) {
  const keys = new Set([...primary.keys(), ...compare.keys()]);
  if (keys.size === 0) return [];
  return Array.from(keys).sort((a, b) => a - b);
}

function baseDualPoint(
  weekNumber: number,
  labels: BlockCompareLabels,
  template?: WeekChartPoint,
): DualWeekPoint {
  const weekLabel = `W${weekNumber}`;
  return {
    label: weekLabel,
    weekLabel,
    weekKey: `compare-align:${weekNumber}`,
    weekNumber,
    blockId: template?.blockId ?? "",
    blockTitle: labels.primary,
    shortBlockLabel: shortBlockLabel(labels.primary),
    weekStartDate: template?.weekStartDate ?? "",
    date: template?.date ?? "",
    value: null,
    compareValue: null,
    seriesPrimaryLabel: labels.primary,
    seriesCompareLabel: labels.compare,
  };
}

export function mergeSingleValueSeriesForCompare(
  primary: SingleValuePoint[],
  compare: SingleValuePoint[],
  labels: BlockCompareLabels,
): DualWeekPoint[] {
  const primarySlots = weekSlotMap(primary, (point) =>
    typeof point.value === "number",
  );
  const compareSlots = weekSlotMap(compare, (point) =>
    typeof point.value === "number",
  );
  const weeks = alignedWeekNumbers(primarySlots, compareSlots);

  return weeks.map((weekNumber) => {
    const p = primarySlots.get(weekNumber);
    const c = compareSlots.get(weekNumber);
    const base = baseDualPoint(weekNumber, labels, p ?? c);
    return {
      ...base,
      value: typeof p?.value === "number" ? p.value : null,
      compareValue: typeof c?.value === "number" ? c.value : null,
      date: p?.date || c?.date || "",
      weekStartDate: p?.weekStartDate || c?.weekStartDate || "",
    };
  });
}

export function mergeE1rmSeriesForCompare(
  primary: E1rmChartPoint[],
  compare: E1rmChartPoint[],
  labels: BlockCompareLabels,
): DualE1rmPoint[] {
  const primarySlots = weekSlotMap(primary, (point) =>
    typeof point.value === "number",
  );
  const compareSlots = weekSlotMap(compare, (point) =>
    typeof point.value === "number",
  );
  const weeks = alignedWeekNumbers(primarySlots, compareSlots);

  return weeks.map((weekNumber) => {
    const p = primarySlots.get(weekNumber);
    const c = compareSlots.get(weekNumber);
    const template = (p ?? c)!;
    return {
      ...template,
      weekKey: `compare-align:${weekNumber}`,
      weekNumber,
      weekLabel: `W${weekNumber}`,
      label: `W${weekNumber}`,
      shortBlockLabel: shortBlockLabel(labels.primary),
      blockTitle: labels.primary,
      value: typeof p?.value === "number" ? p.value : null,
      compareValue: typeof c?.value === "number" ? c.value : null,
      sourceSet: p?.sourceSet ?? null,
      seriesPrimaryLabel: labels.primary,
      seriesCompareLabel: labels.compare,
    };
  });
}

export function mergeRpeSeriesForCompare(
  primary: LiftRpePoint[],
  compare: LiftRpePoint[],
  labels: BlockCompareLabels,
): DualRpePoint[] {
  const hasRpe = (point: LiftRpePoint) =>
    (typeof point.averageRpe === "number" && point.averageRpe > 0) ||
    (typeof point.peakRpe === "number" && point.peakRpe > 0);

  const primarySlots = weekSlotMap(primary, hasRpe);
  const compareSlots = weekSlotMap(compare, hasRpe);
  const weeks = alignedWeekNumbers(primarySlots, compareSlots);

  return weeks.map((weekNumber) => {
    const p = primarySlots.get(weekNumber);
    const c = compareSlots.get(weekNumber);
    const template = (p ?? c)!;
    return {
      ...template,
      weekKey: `compare-align:${weekNumber}`,
      weekNumber,
      weekLabel: `W${weekNumber}`,
      label: `W${weekNumber}`,
      shortBlockLabel: shortBlockLabel(labels.primary),
      blockTitle: labels.primary,
      averageRpe: typeof p?.averageRpe === "number" ? p.averageRpe : null,
      peakRpe: typeof p?.peakRpe === "number" ? p.peakRpe : null,
      compareAverageRpe:
        typeof c?.averageRpe === "number" ? c.averageRpe : null,
      comparePeakRpe: typeof c?.peakRpe === "number" ? c.peakRpe : null,
      seriesPrimaryLabel: labels.primary,
      seriesCompareLabel: labels.compare,
    };
  });
}

export function mergeIntensityDistributionForCompare(
  primary: DistributionBucket[],
  compare: DistributionBucket[],
  labels: BlockCompareLabels,
): DualDistributionBucket[] {
  const compareById = new Map(compare.map((bucket) => [bucket.id, bucket]));

  return primary.map((bucket) => {
    const other = compareById.get(bucket.id);
    return {
      ...bucket,
      comparePercent: other?.percent ?? 0,
      compareCount: other?.count ?? 0,
      seriesPrimaryLabel: labels.primary,
      seriesCompareLabel: labels.compare,
    };
  });
}