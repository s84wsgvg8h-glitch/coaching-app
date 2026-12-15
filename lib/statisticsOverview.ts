import type { SbdLift } from "@/lib/chatVolumeData";
import {
  applyStatisticsPeriodFilter,
  getBlockMetas,
  type BlockMeta,
  type StatisticsPeriodFilter,
} from "@/lib/statisticsChartFilters";
import {
  buildBwWeeklyChart,
  buildWeeklyIntensityChart,
  EMPTY_DATE_RANGE,
  type StatisticsBwRow,
  type StatisticsFatigueRow,
  type StatisticsSetRow,
} from "@/lib/statisticsChartData";
import type { WeeklyVolumeRow } from "@/lib/chatVolumeData";
import {
  buildCombinedWeeklyE1rmSeries,
  buildWeeklyE1rmSeries,
  findE1rmPrIndex,
  formatKg,
  formatPercent,
  getTrendDelta,
  trimE1rmSeriesToPlottedRange,
} from "@/lib/statisticsE1rm";

export type OverviewKpiId =
  | "squat"
  | "bench"
  | "deadlift"
  | "total"
  | "bodyweight";

export type OverviewKpi = {
  id: OverviewKpiId;
  label: string;
  value: string;
  change: string;
  changeTone: "up" | "down" | "neutral";
  /** May include nulls so sparse lifts keep the same X proportion as Bench. */
  sparkline: Array<number | null>;
  sparkColor: string;
};

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function formatSignedKg(delta: number) {
  const sign = delta > 0 ? "+" : "";
  return `${sign}${round1(delta)} kg`;
}

function formatSignedPercent(delta: number) {
  return `${formatPercent(delta)}`;
}

function liftSparkline(setRows: StatisticsSetRow[], lift: SbdLift) {
  // Align onto shared S/B/D weeks (internal null gaps), then trim leading/trailing
  // empty weeks so the sparkline fills the card like the single-lift charts.
  return trimE1rmSeriesToPlottedRange(
    buildWeeklyE1rmSeries(setRows, lift, "weekly_best"),
  ).map((point) => point.value);
}

function liftValues(series: Array<number | null>) {
  return series.filter((value): value is number => value !== null);
}

/**
 * KPI e1RM = max of the same weekly_best series the chart PR badge uses
 * (`findE1rmPrIndex`) — not the latest week.
 */
function liftChartPrPeak(
  setRows: StatisticsSetRow[],
  lift: SbdLift,
): number | null {
  const series = liftSparkline(setRows, lift);
  const prIndex = findE1rmPrIndex(series.map((value) => ({ value })));
  if (prIndex === undefined) return null;
  const peak = series[prIndex];
  return typeof peak === "number" ? peak : null;
}

function topSetRpeSeries(setRows: StatisticsSetRow[]) {
  const grouped = new Map<string, number[]>();

  for (const row of setRows) {
    if (row.rpe === null) continue;

    const existing = grouped.get(row.weekKey) || [];
    existing.push(row.rpe);
    grouped.set(row.weekKey, existing);
  }

  return Array.from(grouped.values()).map((values) => Math.max(...values));
}

function totalHardSets(volumeRows: WeeklyVolumeRow[]) {
  return volumeRows.map(
    (row) => row.squat.sets + row.bench.sets + row.deadlift.sets,
  );
}

function totalTonnage(volumeRows: WeeklyVolumeRow[]) {
  return volumeRows.map(
    (row) =>
      row.squat.tonnage + row.bench.tonnage + row.deadlift.tonnage,
  );
}

function averageIntensitySeries(setRows: StatisticsSetRow[]) {
  const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
  const weekly = new Map<string, number[]>();

  for (const lift of lifts) {
    const points = buildWeeklyIntensityChart(
      setRows,
      lift,
      EMPTY_DATE_RANGE,
      "average",
    );

    for (const point of points) {
      if (point.intensityPct === null) continue;
      const existing = weekly.get(point.weekStartDate) || [];
      existing.push(point.intensityPct);
      weekly.set(point.weekStartDate, existing);
    }
  }

  return Array.from(weekly.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, values]) => round1(average(values)));
}

function fatigueSeries(rows: StatisticsFatigueRow[]) {
  const grouped = new Map<string, number[]>();

  for (const row of rows) {
    const existing = grouped.get(row.weekKey) || [];
    existing.push(row.fatigue);
    grouped.set(row.weekKey, existing);
  }

  return Array.from(grouped.values()).map((values) => Math.round(average(values)));
}

/** First → latest datapoint delta for all-time overview KPIs. */
function allTimeDelta(values: number[], asPercent = false) {
  if (values.length < 2) return 0;

  const first = values[0]!;
  const last = values[values.length - 1]!;
  const delta = last - first;

  if (asPercent && first !== 0) {
    return round1((delta / Math.abs(first)) * 100);
  }

  return round1(delta);
}

function formatAllTimeChangeKg(delta: number) {
  return `${formatSignedKg(delta)} vs start`;
}

function trainingLoadLabel(setRows: StatisticsSetRow[], volumeRows: WeeklyVolumeRow[]) {
  const sets = totalHardSets(volumeRows);
  const rpes = topSetRpeSeries(setRows);
  const recentSets = average(sets.slice(-4));
  const recentRpe = average(rpes.slice(-4));

  if (recentSets >= 32 || recentRpe >= 8.5) return "Zeer hoog";
  if (recentSets >= 28 || recentRpe >= 8.2) return "Hoog";
  if (recentSets >= 18 || recentRpe >= 7.2) return "Normaal";
  return "Laag";
}

export function formatOverviewPeriodLabel(
  period: StatisticsPeriodFilter,
  blockMetas: BlockMeta[],
) {
  if (period.preset === "all") return "All time";
  if (period.preset === "current") {
    const current = blockMetas.at(-1);
    return current?.blockTitle || "Huidig block";
  }
  if (period.preset === "last_year") return "Laatste jaar";
  if (period.preset === "last_4_weeks") return "Laatste 4 weken";
  if (period.preset === "last_3_months") return "3 maanden";
  if (period.preset === "last_6_months") return "6 maanden";
  if (period.preset === "custom") {
    const from = blockMetas.find((block) => block.blockId === period.fromBlockId);
    const to = blockMetas.find((block) => block.blockId === period.toBlockId);
    if (from && to) return `${from.blockTitle} – ${to.blockTitle}`;
    return "Custom range";
  }

  const count =
    period.preset === "last_2"
      ? 2
      : period.preset === "last_4"
        ? 4
        : period.preset === "last_8"
          ? 8
          : 0;

  if (count === 0 || blockMetas.length === 0) return "Alle blocks";

  const selected = blockMetas.slice(-count);
  const first = selected[0]?.blockTitle.match(/\d+/)?.[0];
  const last = selected[selected.length - 1]?.blockTitle.match(/\d+/)?.[0];

  if (first && last) return `Blocks ${first}–${last}`;
  return `Laatste ${count} blocks`;
}

export function filterOverviewData<T extends { blockId: string; date: string }>(
  rows: T[],
  period: StatisticsPeriodFilter,
  blockMetas: BlockMeta[],
) {
  return applyStatisticsPeriodFilter(rows, period, blockMetas);
}

export function buildOverviewKpis(input: {
  setRows: StatisticsSetRow[];
  bwRows: StatisticsBwRow[];
  volumeRows: WeeklyVolumeRow[];
  /** @deprecated Unused — KPI peaks come from the same e1RM series as charts. */
  referenceMaxes?: Record<SbdLift, number | null>;
}) {
  const { setRows, bwRows, volumeRows } = input;

  // Same weekly_best series + PR index as e1RM detail charts — KPI value === chart 🏆.
  // Never fall back to profile current maxes or "latest week" (that desynced KPI from PR).
  const squatPeak = liftChartPrPeak(setRows, "squat");
  const benchPeak = liftChartPrPeak(setRows, "bench");
  const deadliftPeak = liftChartPrPeak(setRows, "deadlift");

  const projectedTotal =
    (squatPeak || 0) + (benchPeak || 0) + (deadliftPeak || 0);

  const projectedSeries = buildCombinedWeeklyE1rmSeries(
    setRows,
    "weekly_best",
  ).map((point) => {
    const lifts = [point.squat, point.bench, point.deadlift].filter(
      (value): value is number => typeof value === "number",
    );
    if (lifts.length === 0) return null;
    return lifts.reduce((sum, value) => sum + value, 0);
  });

  const bwSeries = buildBwWeeklyChart(bwRows, EMPTY_DATE_RANGE).map(
    (point) => point.value,
  );

  const squatSpark = liftSparkline(setRows, "squat");
  const benchSpark = liftSparkline(setRows, "bench");
  const deadliftSpark = liftSparkline(setRows, "deadlift");
  const squatAllTime = allTimeDelta(liftValues(squatSpark));
  const benchAllTime = allTimeDelta(liftValues(benchSpark));
  const deadliftAllTime = allTimeDelta(liftValues(deadliftSpark));
  const projectedAllTime = allTimeDelta(liftValues(projectedSeries));
  const bwAllTime = allTimeDelta(liftValues(bwSeries));

  const kpis: OverviewKpi[] = [
    {
      id: "squat",
      label: "Squat e1RM",
      value: formatKg(squatPeak),
      change: formatAllTimeChangeKg(squatAllTime),
      changeTone: squatAllTime >= 0 ? "up" : "down",
      sparkline: squatSpark,
      sparkColor: "#a855f7",
    },
    {
      id: "bench",
      label: "Bench e1RM",
      value: formatKg(benchPeak),
      change: formatAllTimeChangeKg(benchAllTime),
      changeTone: benchAllTime >= 0 ? "up" : "down",
      sparkline: benchSpark,
      sparkColor: "#3b82f6",
    },
    {
      id: "deadlift",
      label: "Deadlift e1RM",
      value: formatKg(deadliftPeak),
      change: formatAllTimeChangeKg(deadliftAllTime),
      changeTone: deadliftAllTime >= 0 ? "up" : "down",
      sparkline: deadliftSpark,
      sparkColor: "#10b981",
    },
    {
      id: "total",
      label: "Projected total",
      value: formatKg(projectedTotal),
      change: formatAllTimeChangeKg(projectedAllTime),
      changeTone: projectedAllTime >= 0 ? "up" : "down",
      sparkline: projectedSeries,
      sparkColor: "#e5e7eb",
    },
    {
      id: "bodyweight",
      label: "Bodyweight",
      value: (() => {
        const latest = liftValues(bwSeries).at(-1);
        return latest !== undefined ? `${round1(latest)} kg` : "-";
      })(),
      change: formatAllTimeChangeKg(bwAllTime),
      changeTone: bwAllTime <= 0 ? "up" : "neutral",
      sparkline: bwSeries,
      sparkColor: "#94a3b8",
    },
  ];
  return kpis;
}

export function getOverviewBlockMetas(
  setRows: StatisticsSetRow[],
  bwRows: StatisticsBwRow[],
  volumeRows: WeeklyVolumeRow[],
) {
  return getBlockMetas([
    ...setRows.map((row) => ({
      blockId: row.blockId,
      blockTitle: row.blockTitle,
      date: row.date,
    })),
    ...bwRows.map((row) => ({
      blockId: row.blockId,
      blockTitle: row.blockTitle,
      date: row.date,
    })),
    ...volumeRows.map((row) => ({
      blockId: row.blockId,
      blockTitle: row.blockTitle,
      date: row.date,
    })),
  ]);
}

export function buildOverviewMiniMetrics(input: {
  setRows: StatisticsSetRow[];
  bwRows: StatisticsBwRow[];
  volumeRows: WeeklyVolumeRow[];
  fatigueRows: StatisticsFatigueRow[];
}) {
  const sets = totalHardSets(input.volumeRows);
  const tonnage = totalTonnage(input.volumeRows);
  const intensity = averageIntensitySeries(input.setRows);
  const fatigue = fatigueSeries(input.fatigueRows);
  const bodyweight = buildBwWeeklyChart(input.bwRows, EMPTY_DATE_RANGE)
    .map((point) => point.value)
    .filter((value): value is number => value !== null);

  const volumeAllTime = allTimeDelta(sets, true);
  const tonnageAllTime = allTimeDelta(tonnage, true);
  const intensityAllTime = allTimeDelta(intensity, true);
  const fatigueAllTime = allTimeDelta(fatigue);

  return {
    volume: {
      value:
        sets.length > 0
          ? `${Math.round(average(sets.slice(-4)))} sets`
          : "-",
      change: formatSignedPercent(volumeAllTime),
      series: sets,
      color: "#3b82f6",
    },
    tonnage: {
      value:
        tonnage.length > 0
          ? `${round1(average(tonnage.slice(-4)) / 1000)} ton`
          : "-",
      change: formatSignedPercent(tonnageAllTime),
      series: tonnage,
      color: "#10b981",
    },
    intensity: {
      value:
        intensity.length > 0
          ? `${Math.round(average(intensity.slice(-4)))}%`
          : "-",
      change: formatSignedPercent(intensityAllTime),
      series: intensity,
      color: "#a855f7",
    },
    fatigue: {
      value:
        fatigue.length > 0
          ? `${Math.round(average(fatigue.slice(-4)))} / 100`
          : "-",
      change: `${fatigueAllTime >= 0 ? "+" : ""}${fatigueAllTime}`,
      series: fatigue,
      color: "#f97316",
    },
    bodyweight: {
      value:
        bodyweight.length > 0
          ? formatKg(bodyweight[bodyweight.length - 1])
          : "-",
      change: formatSignedKg(allTimeDelta(bodyweight)),
      series: bodyweight,
      color: "#94a3b8",
    },
  };
}
