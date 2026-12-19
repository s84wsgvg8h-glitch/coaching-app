import type { SbdLift } from "@/lib/chatVolumeData";
import type { E1rmChartMode } from "@/lib/statisticsE1rm";
import type { StatisticsPeriodFilter } from "@/lib/statisticsChartFilters";
import type { PrescribedVolumeMode } from "@/lib/statisticsChartData";

export type StatisticsLiftTab = "all" | SbdLift;

export type StatisticsOverviewPrefs = {
  chartModes: {
    all: E1rmChartMode;
    squat: E1rmChartMode;
    bench: E1rmChartMode;
    deadlift: E1rmChartMode;
    bw: E1rmChartMode;
  };
  period: StatisticsPeriodFilter;
  /** Optional second block overlay on charts (block id). */
  compareBlockId: string;
  liftFilter: StatisticsLiftTab;
  /** Mobile Tracking segment: Alles | Squat | Bench | Deadlift */
  mobileLift: StatisticsLiftTab;
  /** Voorgeschreven volume chart: sets vs herhalingen */
  prescribedVolumeMode: PrescribedVolumeMode;
};

export const DEFAULT_STATISTICS_OVERVIEW_PREFS: StatisticsOverviewPrefs = {
  chartModes: {
    all: "weekly_best",
    squat: "weekly_best",
    bench: "weekly_best",
    deadlift: "weekly_best",
    bw: "weekly_average",
  },
  period: { preset: "all" },
  compareBlockId: "",
  liftFilter: "all",
  mobileLift: "all",
  prescribedVolumeMode: "sets",
};

const STORAGE_PREFIX = "limitless.statistics.overview";

const VALID_MODES = new Set<E1rmChartMode>([
  "weekly_best",
  "weekly_average",
  "raw",
]);

const VALID_TABS = new Set<StatisticsLiftTab>([
  "all",
  "squat",
  "bench",
  "deadlift",
]);

const VALID_PRESCRIBED_VOLUME_MODES = new Set<PrescribedVolumeMode>([
  "sets",
  "reps",
]);

export function statisticsOverviewPrefsKey(viewerId: string) {
  return `${STORAGE_PREFIX}:${viewerId}`;
}

function sanitizeMode(
  value: unknown,
  fallback: E1rmChartMode,
): E1rmChartMode {
  return typeof value === "string" && VALID_MODES.has(value as E1rmChartMode)
    ? (value as E1rmChartMode)
    : fallback;
}

function sanitizePeriod(value: unknown): StatisticsPeriodFilter {
  if (!value || typeof value !== "object") {
    return DEFAULT_STATISTICS_OVERVIEW_PREFS.period;
  }

  const raw = value as Partial<StatisticsPeriodFilter>;
  if (typeof raw.preset !== "string") {
    return DEFAULT_STATISTICS_OVERVIEW_PREFS.period;
  }

  return {
    preset: raw.preset,
    ...(typeof raw.fromBlockId === "string"
      ? { fromBlockId: raw.fromBlockId }
      : {}),
    ...(typeof raw.toBlockId === "string" ? { toBlockId: raw.toBlockId } : {}),
  };
}

function mergePrefs(
  partial: Partial<StatisticsOverviewPrefs> | null | undefined,
): StatisticsOverviewPrefs {
  const defaults = DEFAULT_STATISTICS_OVERVIEW_PREFS;
  const modes = partial?.chartModes;

  // Intentionally ignore legacy `variantFilters` from older localStorage
  // (Primary/Secondary/Tertiary/Quaternary). e1RM always uses full lift family.
  return {
    chartModes: {
      all: sanitizeMode(modes?.all, defaults.chartModes.all),
      squat: sanitizeMode(modes?.squat, defaults.chartModes.squat),
      bench: sanitizeMode(modes?.bench, defaults.chartModes.bench),
      deadlift: sanitizeMode(modes?.deadlift, defaults.chartModes.deadlift),
      bw: sanitizeMode(modes?.bw, defaults.chartModes.bw),
    },
    period: sanitizePeriod(partial?.period),
    compareBlockId:
      typeof partial?.compareBlockId === "string" ? partial.compareBlockId : "",
    liftFilter:
      typeof partial?.liftFilter === "string" &&
      VALID_TABS.has(partial.liftFilter)
        ? partial.liftFilter
        : defaults.liftFilter,
    mobileLift:
      typeof partial?.mobileLift === "string" &&
      VALID_TABS.has(partial.mobileLift)
        ? partial.mobileLift
        : defaults.mobileLift,
    prescribedVolumeMode:
      typeof partial?.prescribedVolumeMode === "string" &&
      VALID_PRESCRIBED_VOLUME_MODES.has(
        partial.prescribedVolumeMode as PrescribedVolumeMode,
      )
        ? (partial.prescribedVolumeMode as PrescribedVolumeMode)
        : defaults.prescribedVolumeMode,
  };
}

function getLocalStorage(): Storage | null {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (!storage) return null;
    // Touch to detect blocked / missing implementations.
    const probeKey = `${STORAGE_PREFIX}:__probe`;
    storage.setItem(probeKey, "1");
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

export function loadStatisticsOverviewPrefs(
  viewerId: string | null | undefined,
): StatisticsOverviewPrefs {
  if (!viewerId) return DEFAULT_STATISTICS_OVERVIEW_PREFS;

  const storage = getLocalStorage();
  if (!storage) return DEFAULT_STATISTICS_OVERVIEW_PREFS;

  try {
    const raw = storage.getItem(statisticsOverviewPrefsKey(viewerId));
    if (!raw) return DEFAULT_STATISTICS_OVERVIEW_PREFS;
    return mergePrefs(JSON.parse(raw) as Partial<StatisticsOverviewPrefs>);
  } catch {
    return DEFAULT_STATISTICS_OVERVIEW_PREFS;
  }
}

export function saveStatisticsOverviewPrefs(
  viewerId: string | null | undefined,
  prefs: StatisticsOverviewPrefs,
) {
  if (!viewerId) return;

  const storage = getLocalStorage();
  if (!storage) return;

  try {
    storage.setItem(
      statisticsOverviewPrefsKey(viewerId),
      JSON.stringify(mergePrefs(prefs)),
    );
  } catch {
    // Ignore quota / private-mode failures.
  }
}
