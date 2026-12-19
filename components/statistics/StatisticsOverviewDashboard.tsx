"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { SbdLift } from "@/lib/chatVolumeData";
import { formatLiftLabel, formatTonnage } from "@/lib/chatVolumeData";
import type {
  StatisticsBwRow,
  StatisticsFatigueRow,
  StatisticsRecoveryRow,
  StatisticsSetRow,
} from "@/lib/statisticsChartData";
import {
  buildCheckinWeeklyChart,
  buildLiftIntensityDistribution,
  buildLiftRpeChart,
  buildPrescribedVolumeChart,
  buildTonnageChartFromSetRows,
  EMPTY_DATE_RANGE,
  type StatisticsPrescriptionInput,
} from "@/lib/statisticsChartData";
import { LIMITLESS_CHART_COLORS } from "@/lib/ipfPoints";
import type { WeeklyVolumeRow } from "@/lib/chatVolumeData";
import {
  buildOverviewKpis,
  filterOverviewData,
  formatOverviewPeriodLabel,
  getOverviewBlockMetas,
  type OverviewKpiId,
} from "@/lib/statisticsOverview";
import {
  comparePeriodForBlock,
  mergeE1rmSeriesForCompare,
  mergeIntensityDistributionForCompare,
  mergeRpeSeriesForCompare,
  mergeSingleValueSeriesForCompare,
  resolveCompareBlockTitle,
  type BlockCompareLabels,
} from "@/lib/statisticsBlockCompare";
import {
  buildCombinedWeeklyE1rmSeries,
  buildSharedE1rmWeekDomain,
  buildWeeklyE1rmSeries,
  formatE1rmChartStatusLine,
  formatKg,
  trimE1rmSeriesToPlottedRange,
  type E1rmChartMode,
} from "@/lib/statisticsE1rm";
import {
  DEFAULT_STATISTICS_OVERVIEW_PREFS,
  loadStatisticsOverviewPrefs,
  saveStatisticsOverviewPrefs,
  type StatisticsLiftTab,
} from "@/lib/statisticsChartPreferences";
import { exportRowsToCsv } from "@/lib/statisticsExport";
import type { StatisticsPeriodFilter } from "@/lib/statisticsChartFilters";
import { TONNAGE_LIFT_VARIANT_FILTER } from "@/lib/statisticsLiftCatalog";
import KpiCard from "@/components/statistics/dashboard/KpiCard";
import ChartCard, { BlockSpanFooter } from "@/components/statistics/dashboard/ChartCard";
import ChartModeSelect from "@/components/statistics/dashboard/ChartModeSelect";
import TrackingChartCard from "@/components/statistics/dashboard/TrackingChartCard";
import TimeScopeSelect from "@/components/statistics/dashboard/TimeScopeSelect";
import CompareBlockSelect from "@/components/statistics/dashboard/CompareBlockSelect";
import {
  mergeChartOverlay,
  type ChartOverlayMetric,
} from "@/lib/statisticsChartOverlay";
import {
  computeAverageWeeklyBwChange,
  formatAverageWeeklyBwChange,
} from "@/lib/statisticsBwTrend";
import {
  CheckinLineChart,
  E1rmAllLiftsChart,
  E1rmAllLiftsChartFooter,
  E1rmLiftChart,
  LiftDistributionChart,
  LiftPrescribedVolumeChart,
  LiftRpeChart,
  LiftTonnageChart,
} from "@/components/statistics/dashboard/E1rmCharts";
import PrescribedVolumeModeToggle from "@/components/statistics/dashboard/PrescribedVolumeModeToggle";

type StatisticsOverviewDashboardProps = {
  setRows: StatisticsSetRow[];
  bwRows: StatisticsBwRow[];
  volumeRows: WeeklyVolumeRow[];
  fatigueRows: StatisticsFatigueRow[];
  recoveryRows: StatisticsRecoveryRow[];
  referenceMaxes: Record<SbdLift, number | null>;
  prescriptionInput?: StatisticsPrescriptionInput | null;
  /** Auth user id — used to persist chart settings in localStorage. */
  viewerId?: string | null;
  /** Optional controlled period from StatisticsView. */
  period?: StatisticsPeriodFilter;
  onPeriodChange?: (period: StatisticsPeriodFilter) => void;
};

type ChartVisibility = {
  all: boolean;
  squat: boolean;
  bench: boolean;
  deadlift: boolean;
};

type LiftChartFilter = StatisticsLiftTab;

const DEFAULT_VISIBILITY: ChartVisibility = {
  all: true,
  squat: true,
  bench: true,
  deadlift: true,
};

const LIFT_CHART_FILTERS: Array<{
  id: LiftChartFilter;
  label: string;
  activeClassName: string;
}> = [
  {
    id: "all",
    label: "Alle",
    activeClassName: "bg-app-accent text-white border-transparent",
  },
  {
    id: "squat",
    label: "Squat",
    activeClassName: "border-transparent bg-violet-500/20 text-violet-300",
  },
  {
    id: "bench",
    label: "Bench",
    activeClassName: "border-transparent bg-blue-500/20 text-blue-300",
  },
  {
    id: "deadlift",
    label: "Deadlift",
    activeClassName: "border-transparent bg-emerald-500/20 text-emerald-300",
  },
];

const LIFT_SEGMENTS: Array<{ id: StatisticsLiftTab; label: string }> = [
  { id: "all", label: "Alles" },
  { id: "squat", label: "Squat" },
  { id: "bench", label: "Bench" },
  { id: "deadlift", label: "Deadlift" },
];

const KPI_MODAL_META: Record<
  OverviewKpiId,
  { title: string; subtitle: string }
> = {
  squat: {
    title: "Squat e1RM",
    subtitle: "Hoogste e1RM per week",
  },
  bench: {
    title: "Bench e1RM",
    subtitle: "Hoogste e1RM per week",
  },
  deadlift: {
    title: "Deadlift e1RM",
    subtitle: "Hoogste e1RM per week",
  },
  total: {
    title: "Projected total",
    subtitle: "e1RM per lift · basis voor projected total",
  },
  bodyweight: {
    title: "Bodyweight",
    subtitle: "BW trend per programmaweek",
  },
};

function visibilityForLiftFilter(filter: LiftChartFilter): ChartVisibility {
  if (filter === "all") return DEFAULT_VISIBILITY;
  return {
    all: false,
    squat: filter === "squat",
    bench: filter === "bench",
    deadlift: filter === "deadlift",
  };
}

function latestSeriesValue(values: Array<number | null | undefined>) {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const value = values[i];
    if (typeof value === "number") return value;
  }
  return null;
}

function KpiChartModal({
  title,
  subtitle,
  controls,
  footer,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  controls?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90dvh] w-full max-w-6xl overflow-auto rounded-t-2xl border border-app-border bg-app-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:rounded-2xl sm:pt-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold tracking-tight text-app-text">
              {title}
            </h3>
            <p className="mt-1 text-sm text-app-muted">{subtitle}</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            {controls}
            <button
              type="button"
              onClick={onClose}
              className="app-focus-ring flex h-11 w-11 shrink-0 items-center justify-center self-end rounded-xl border border-app-border text-app-muted transition hover:bg-app-surface-hover hover:text-app-text sm:self-auto"
              aria-label="Sluiten"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="h-[min(70vh,calc(90dvh-8rem))] min-h-[240px]">{children}</div>
        {footer}
      </div>
    </div>
  );
}

export default function StatisticsOverviewDashboard({
  setRows,
  bwRows,
  volumeRows,
  fatigueRows,
  recoveryRows,
  referenceMaxes,
  prescriptionInput = null,
  viewerId = null,
  period: controlledPeriod,
  onPeriodChange,
}: StatisticsOverviewDashboardProps) {
  const initialPrefs = useMemo(
    () => loadStatisticsOverviewPrefs(viewerId),
    // Hydrate once per viewer — intentional; later edits persist via effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewerId],
  );

  const [internalPeriod, setInternalPeriod] = useState<StatisticsPeriodFilter>(
    () => initialPrefs.period,
  );
  const period = controlledPeriod ?? internalPeriod;
  const setPeriod = onPeriodChange ?? setInternalPeriod;
  const [mobileLift, setMobileLift] = useState<StatisticsLiftTab>(
    () => initialPrefs.mobileLift,
  );
  const [liftFilter, setLiftFilter] = useState<LiftChartFilter>(
    () => initialPrefs.liftFilter,
  );
  const [visibility, setVisibility] = useState<ChartVisibility>(() =>
    visibilityForLiftFilter(initialPrefs.liftFilter),
  );
  const [expandedKpi, setExpandedKpi] = useState<OverviewKpiId | null>(null);
  const [chartModes, setChartModes] = useState<Record<string, E1rmChartMode>>(
    () => ({ ...initialPrefs.chartModes }),
  );
  const [chartOverlays, setChartOverlays] = useState<
    Record<string, ChartOverlayMetric>
  >({
    all: "none",
    squat: "none",
    bench: "none",
    deadlift: "none",
  });
  const [prescribedVolumeMode, setPrescribedVolumeMode] = useState(
    () => initialPrefs.prescribedVolumeMode,
  );
  const [compareBlockId, setCompareBlockId] = useState(
    () => initialPrefs.compareBlockId,
  );

  useEffect(() => {
    saveStatisticsOverviewPrefs(viewerId, {
      chartModes: {
        all: chartModes.all || DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes.all,
        squat:
          chartModes.squat || DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes.squat,
        bench:
          chartModes.bench || DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes.bench,
        deadlift:
          chartModes.deadlift ||
          DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes.deadlift,
        bw: chartModes.bw || DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes.bw,
      },
      period,
      compareBlockId,
      liftFilter,
      mobileLift,
      prescribedVolumeMode,
    });
  }, [
    viewerId,
    chartModes,
    period,
    compareBlockId,
    liftFilter,
    mobileLift,
    prescribedVolumeMode,
  ]);

  const blockMetas = useMemo(
    () => getOverviewBlockMetas(setRows, bwRows, volumeRows),
    [setRows, bwRows, volumeRows],
  );

  const compareActive = Boolean(compareBlockId);
  const blockCompareLabels = useMemo((): BlockCompareLabels | null => {
    if (!compareActive) return null;
    return {
      primary: formatOverviewPeriodLabel(period, blockMetas),
      compare: resolveCompareBlockTitle(blockMetas, compareBlockId),
    };
  }, [compareActive, period, blockMetas, compareBlockId]);

  const compareSetRows = useMemo(() => {
    if (!compareActive) return [];
    return filterOverviewData(
      setRows,
      comparePeriodForBlock(compareBlockId),
      blockMetas,
    );
  }, [compareActive, setRows, compareBlockId, blockMetas]);

  const filteredSetRows = useMemo(
    () => filterOverviewData(setRows, period, blockMetas),
    [setRows, period, blockMetas],
  );
  const filteredBwRows = useMemo(
    () => filterOverviewData(bwRows, period, blockMetas),
    [bwRows, period, blockMetas],
  );
  const filteredVolumeRows = useMemo(
    () => filterOverviewData(volumeRows, period, blockMetas),
    [volumeRows, period, blockMetas],
  );
  const filteredFatigueRows = useMemo(
    () => filterOverviewData(fatigueRows, period, blockMetas),
    [fatigueRows, period, blockMetas],
  );
  const filteredRecoveryRows = useMemo(
    () => filterOverviewData(recoveryRows, period, blockMetas),
    [recoveryRows, period, blockMetas],
  );

  const overlayInput = useMemo(
    () => ({
      setRows: filteredSetRows,
      bwRows: filteredBwRows,
      fatigueRows: filteredFatigueRows,
      recoveryRows: filteredRecoveryRows,
    }),
    [filteredSetRows, filteredBwRows, filteredFatigueRows, filteredRecoveryRows],
  );

  const kpis = useMemo(
    () =>
      buildOverviewKpis({
        setRows: filteredSetRows,
        bwRows: filteredBwRows,
        volumeRows: filteredVolumeRows,
        referenceMaxes,
      }),
    [filteredSetRows, filteredBwRows, filteredVolumeRows, referenceMaxes],
  );

  const combinedData = useMemo(() => {
    const series = buildCombinedWeeklyE1rmSeries(
      filteredSetRows,
      chartModes.all,
    );
    return mergeChartOverlay(series, chartOverlays.all, {
      mode: chartModes.all,
      ...overlayInput,
    });
  }, [filteredSetRows, chartModes.all, chartOverlays.all, overlayInput]);

  const liftCharts = useMemo(() => {
    const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
    return lifts.map((lift) => {
      const primarySeries = trimE1rmSeriesToPlottedRange(
        buildWeeklyE1rmSeries(
          filteredSetRows,
          lift,
          chartModes[lift],
          undefined,
          buildSharedE1rmWeekDomain(
            filteredSetRows,
            TONNAGE_LIFT_VARIANT_FILTER,
            { lift },
          ),
        ),
      );

      if (compareActive && blockCompareLabels) {
        const compareSeries = trimE1rmSeriesToPlottedRange(
          buildWeeklyE1rmSeries(
            compareSetRows,
            lift,
            chartModes[lift],
            undefined,
            buildSharedE1rmWeekDomain(
              compareSetRows,
              TONNAGE_LIFT_VARIANT_FILTER,
              { lift },
            ),
          ),
        );
        return {
          lift,
          blockCompare: true,
          data: mergeE1rmSeriesForCompare(
            primarySeries,
            compareSeries,
            blockCompareLabels,
          ),
        };
      }

      return {
        lift,
        blockCompare: false,
        data: mergeChartOverlay(primarySeries, chartOverlays[lift], {
          mode: chartModes[lift],
          ...overlayInput,
        }),
      };
    });
  }, [
    filteredSetRows,
    compareSetRows,
    chartModes,
    chartOverlays,
    overlayInput,
    compareActive,
    blockCompareLabels,
  ]);

  const liftChartById = useMemo(() => {
    return Object.fromEntries(
      liftCharts.map(({ lift, data }) => [lift, data]),
    ) as Record<SbdLift, (typeof liftCharts)[number]["data"]>;
  }, [liftCharts]);

  const tonnageByLift = useMemo(() => {
    const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
    return Object.fromEntries(
      lifts.map((lift) => {
        const primary = buildTonnageChartFromSetRows(
          filteredSetRows,
          lift,
          EMPTY_DATE_RANGE,
        );
        if (!compareActive || !blockCompareLabels) return [lift, primary];
        const compare = buildTonnageChartFromSetRows(
          compareSetRows,
          lift,
          EMPTY_DATE_RANGE,
        );
        return [
          lift,
          mergeSingleValueSeriesForCompare(primary, compare, blockCompareLabels),
        ];
      }),
    ) as Record<SbdLift, ReturnType<typeof buildTonnageChartFromSetRows>>;
  }, [filteredSetRows, compareSetRows, compareActive, blockCompareLabels]);

  const prescribedVolumeByLift = useMemo(() => {
    const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
    return Object.fromEntries(
      lifts.map((lift) => {
        const primary = filterOverviewData(
          buildPrescribedVolumeChart(
            prescriptionInput,
            lift,
            prescribedVolumeMode,
            EMPTY_DATE_RANGE,
          ),
          period,
          blockMetas,
        );
        if (!compareActive || !blockCompareLabels) return [lift, primary];
        const compare = filterOverviewData(
          buildPrescribedVolumeChart(
            prescriptionInput,
            lift,
            prescribedVolumeMode,
            EMPTY_DATE_RANGE,
          ),
          comparePeriodForBlock(compareBlockId),
          blockMetas,
        );
        return [
          lift,
          mergeSingleValueSeriesForCompare(primary, compare, blockCompareLabels),
        ];
      }),
    ) as Record<SbdLift, ReturnType<typeof buildPrescribedVolumeChart>>;
  }, [
    prescriptionInput,
    prescribedVolumeMode,
    period,
    blockMetas,
    compareActive,
    compareBlockId,
    blockCompareLabels,
  ]);

  const rpeByLift = useMemo(() => {
    const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
    return Object.fromEntries(
      lifts.map((lift) => {
        const primary = buildLiftRpeChart(
          filteredSetRows,
          lift,
          EMPTY_DATE_RANGE,
          TONNAGE_LIFT_VARIANT_FILTER,
          compareActive ? undefined : liftChartById[lift],
        );
        if (!compareActive || !blockCompareLabels) return [lift, primary];
        const compareAxis = trimE1rmSeriesToPlottedRange(
          buildWeeklyE1rmSeries(
            compareSetRows,
            lift,
            chartModes[lift],
            undefined,
            buildSharedE1rmWeekDomain(
              compareSetRows,
              TONNAGE_LIFT_VARIANT_FILTER,
              { lift },
            ),
          ),
        );
        const compare = buildLiftRpeChart(
          compareSetRows,
          lift,
          EMPTY_DATE_RANGE,
          TONNAGE_LIFT_VARIANT_FILTER,
          compareAxis,
        );
        return [lift, mergeRpeSeriesForCompare(primary, compare, blockCompareLabels)];
      }),
    ) as Record<SbdLift, ReturnType<typeof buildLiftRpeChart>>;
  }, [
    filteredSetRows,
    compareSetRows,
    liftChartById,
    compareActive,
    blockCompareLabels,
    chartModes,
  ]);

  const intensityDistByLift = useMemo(() => {
    const lifts: SbdLift[] = ["squat", "bench", "deadlift"];
    return Object.fromEntries(
      lifts.map((lift) => {
        const primary = buildLiftIntensityDistribution(
          filteredSetRows,
          lift,
          EMPTY_DATE_RANGE,
        );
        if (!compareActive || !blockCompareLabels) return [lift, primary];
        const compare = buildLiftIntensityDistribution(
          compareSetRows,
          lift,
          EMPTY_DATE_RANGE,
        );
        return [
          lift,
          mergeIntensityDistributionForCompare(
            primary,
            compare,
            blockCompareLabels,
          ),
        ];
      }),
    ) as Record<SbdLift, ReturnType<typeof buildLiftIntensityDistribution>>;
  }, [filteredSetRows, compareSetRows, compareActive, blockCompareLabels]);

  const activeLift: SbdLift | null =
    mobileLift === "all" ? null : mobileLift;

  const mobileE1rmSeries = useMemo(() => {
    if (!activeLift) return [];
    return liftChartById[activeLift];
  }, [activeLift, liftChartById]);

  const mobileTonnageSeries = useMemo(() => {
    if (!activeLift) return [];
    return tonnageByLift[activeLift];
  }, [activeLift, tonnageByLift]);

  const mobilePrescribedVolumeSeries = useMemo(() => {
    if (!activeLift) return [];
    return prescribedVolumeByLift[activeLift];
  }, [activeLift, prescribedVolumeByLift]);

  const mobilePrescribedVolumeValue = useMemo(() => {
    const total = mobilePrescribedVolumeSeries.reduce(
      (sum, point) => sum + (typeof point.value === "number" ? point.value : 0),
      0,
    );
    if (total <= 0) return "—";
    return prescribedVolumeMode === "sets"
      ? `${total} sets`
      : `${total} herh.`;
  }, [mobilePrescribedVolumeSeries, prescribedVolumeMode]);

  const mobileRpeSeries = useMemo(() => {
    if (!activeLift) return [];
    return rpeByLift[activeLift];
  }, [activeLift, rpeByLift]);

  const mobileIntensityDist = useMemo(() => {
    if (!activeLift) return [];
    return intensityDistByLift[activeLift];
  }, [activeLift, intensityDistByLift]);

  const mobileE1rmValue = useMemo(() => {
    const latest = latestSeriesValue(
      mobileE1rmSeries.map((point) => point.value),
    );
    return formatKg(latest);
  }, [mobileE1rmSeries]);

  const mobileVolumeValue = useMemo(() => {
    const total = mobileTonnageSeries.reduce(
      (sum, point) => sum + (typeof point.value === "number" ? point.value : 0),
      0,
    );
    return total > 0 ? formatTonnage(total) : "—";
  }, [mobileTonnageSeries]);

  const mobileCombinedE1rmValue = useMemo(() => {
    const latest = combinedData
      .map((point) => {
        const values = [point.squat, point.bench, point.deadlift].filter(
          (value): value is number => typeof value === "number",
        );
        return values.length ? Math.max(...values) : null;
      })
      .filter((value): value is number => value !== null);
    return formatKg(latestSeriesValue(latest));
  }, [combinedData]);

  const bwChartData = useMemo(
    () =>
      buildCheckinWeeklyChart(filteredBwRows, (row) => row.bw, chartModes.bw),
    [filteredBwRows, chartModes.bw],
  );

  const bwWeeklyTrend = useMemo(
    () => formatAverageWeeklyBwChange(computeAverageWeeklyBwChange(bwChartData)),
    [bwChartData],
  );

  const mobileBwValue = useMemo(() => {
    const latest = latestSeriesValue(bwChartData.map((point) => point.value));
    return formatKg(latest);
  }, [bwChartData]);

  const mobileRpeValue = useMemo(() => {
    const peaks = mobileRpeSeries
      .map((point) => point.peakRpe)
      .filter((value): value is number => typeof value === "number");
    const latest = latestSeriesValue(peaks);
    return latest !== null ? latest.toFixed(1).replace(/\.0$/, "") : "—";
  }, [mobileRpeSeries]);

  function setChartMode(chartKey: string, mode: E1rmChartMode) {
    setChartModes((current) => ({ ...current, [chartKey]: mode }));
  }

  function setChartOverlay(chartKey: string, overlay: ChartOverlayMetric) {
    setChartOverlays((current) => ({ ...current, [chartKey]: overlay }));
  }

  function resetChart(chartKey: string) {
    setChartMode(chartKey, "weekly_best");
    setChartOverlay(chartKey, "none");
  }

  function hideChart(chartKey: keyof ChartVisibility) {
    setVisibility((current) => ({ ...current, [chartKey]: false }));
  }

  function applyLiftFilter(next: LiftChartFilter) {
    setLiftFilter(next);
    setVisibility(visibilityForLiftFilter(next));
  }

  const closeExpandedKpi = useCallback(() => {
    setExpandedKpi(null);
  }, []);

  const expandedMeta = expandedKpi ? KPI_MODAL_META[expandedKpi] : null;

  function renderLiftDetailCharts(lift: SbdLift) {
    const e1rmData = liftChartById[lift];
    const tonnageData = tonnageByLift[lift];
    const prescribedData = prescribedVolumeByLift[lift];
    const rpeData = rpeByLift[lift];
    const intensityData = intensityDistByLift[lift];
    const blockCompare =
      liftCharts.find((entry) => entry.lift === lift)?.blockCompare ?? false;
    const accent = LIMITLESS_CHART_COLORS[lift];
    const prescribedSubtitle =
      prescribedVolumeMode === "sets"
        ? "Geplande sets per week uit programma (alle varianten)"
        : "Geplande herhalingen per week (sets × reps, alle varianten)";

    return (
      <div className="contents">
        <div className="min-w-0">
          <ChartCard
            title={`e1RM — ${formatLiftLabel(lift)}`}
            supportsOverlay
            overlayMetric={chartOverlays[lift]}
            onOverlayChange={(overlay) => setChartOverlay(lift, overlay)}
            overlayExclude={[`e1rm_${lift}` as ChartOverlayMetric]}
            chartMode={chartModes[lift]}
            onChartModeChange={(mode) => setChartMode(lift, mode)}
            axisFooter={
              blockCompare ? undefined : <BlockSpanFooter data={e1rmData} />
            }
            onHide={() => hideChart(lift)}
            onReset={() => resetChart(lift)}
            onExport={() =>
              exportRowsToCsv(
                `e1rm-${lift}.csv`,
                e1rmData as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <E1rmLiftChart
              data={e1rmData}
              lift={lift}
              showPr={(chartModes[lift] || "weekly_best") === "weekly_best"}
              overlayMetric={chartOverlays[lift]}
              blockCompare={blockCompare}
            />
          </ChartCard>
        </div>
        <div className="min-w-0">
          <ChartCard
            title={`Tonnage — ${formatLiftLabel(lift)}`}
            subtitle="Totaal volume per week (alle varianten)"
            axisFooter={
              blockCompare ? undefined : <BlockSpanFooter data={tonnageData} />
            }
            onExport={() =>
              exportRowsToCsv(
                `tonnage-${lift}.csv`,
                tonnageData as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <LiftTonnageChart
              data={tonnageData}
              lift={lift}
              blockCompare={blockCompare}
            />
          </ChartCard>
        </div>
        <div className="min-w-0">
          <ChartCard
            title={`Voorgeschreven volume — ${formatLiftLabel(lift)}`}
            subtitle={prescribedSubtitle}
            controls={
              <PrescribedVolumeModeToggle
                value={prescribedVolumeMode}
                onChange={setPrescribedVolumeMode}
              />
            }
            axisFooter={
              blockCompare ? undefined : (
                <BlockSpanFooter data={prescribedData} />
              )
            }
            onExport={() =>
              exportRowsToCsv(
                `voorgeschreven-volume-${lift}.csv`,
                prescribedData as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <LiftPrescribedVolumeChart
              data={prescribedData}
              lift={lift}
              mode={prescribedVolumeMode}
              blockCompare={blockCompare}
            />
          </ChartCard>
        </div>
        <div className="min-w-0">
          <ChartCard
            title={`Intensity distribution — ${formatLiftLabel(lift)}`}
            subtitle="% sets vs 1RM toen (alle varianten)"
            heightClass="h-[240px]"
            onExport={() =>
              exportRowsToCsv(
                `intensity-dist-${lift}.csv`,
                intensityData as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <LiftDistributionChart
              data={intensityData}
              color={accent}
              emptyMessage="Geen intensity data voor deze lift."
              blockCompare={blockCompare}
            />
          </ChartCard>
        </div>
        <div className="min-w-0">
          <ChartCard
            title={`RPE — ${formatLiftLabel(lift)}`}
            subtitle="Gemiddelde + piek atleet-RPE per week"
            axisFooter={
              blockCompare ? undefined : <BlockSpanFooter data={rpeData} />
            }
            onExport={() =>
              exportRowsToCsv(
                `rpe-${lift}.csv`,
                rpeData as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <LiftRpeChart
              data={rpeData}
              lift={lift}
              blockCompare={blockCompare}
            />
          </ChartCard>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Mobile Tracking layout */}
      <div className="space-y-5 md:hidden">
        <div className="flex w-full flex-col gap-2">
          <TimeScopeSelect
            period={period}
            blockMetas={blockMetas}
            onChange={setPeriod}
            className="w-full"
          />
          <CompareBlockSelect
            blockMetas={blockMetas}
            value={compareBlockId}
            onChange={setCompareBlockId}
            className="w-full"
          />
        </div>

        <div
          className="flex w-full rounded-xl bg-app-surface-muted p-1"
          role="tablist"
          aria-label="Lift filter"
        >
          {LIFT_SEGMENTS.map((segment) => {
            const isActive = mobileLift === segment.id;
            return (
              <button
                key={segment.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setMobileLift(segment.id)}
                className={`app-focus-ring min-h-11 flex-1 rounded-lg px-1.5 text-[12px] font-semibold transition sm:px-2 sm:text-sm ${
                  isActive
                    ? "bg-app-text text-app-bg shadow-sm"
                    : "text-app-muted hover:text-app-text"
                }`}
              >
                {segment.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-4">
          {mobileLift === "all" ? (
            <>
              <TrackingChartCard
                title="Estimated 1RM"
                subtitle="Squat · Bench · Deadlift"
                value={mobileCombinedE1rmValue}
                footer={
                  <E1rmAllLiftsChartFooter data={combinedData} />
                }
              >
                <E1rmAllLiftsChart data={combinedData} />
              </TrackingChartCard>

              <TrackingChartCard
                title="Bodyweight"
                subtitle={bwWeeklyTrend ? `Trend · ${bwWeeklyTrend}` : "BW per week"}
                value={mobileBwValue}
                footer={
                  <BlockSpanFooter
                    data={bwChartData.map((point) => ({
                      blockId: point.blockId,
                      shortBlockLabel: point.shortBlockLabel,
                    }))}
                  />
                }
              >
                <CheckinLineChart
                  data={bwChartData}
                  color={LIMITLESS_CHART_COLORS.accent}
                  name="BW"
                  valueSuffix="kg"
                />
              </TrackingChartCard>
            </>
          ) : activeLift ? (
            <>
              <TrackingChartCard
                title="Estimated 1RM"
                subtitle={formatE1rmChartStatusLine(
                  chartModes[activeLift] || "weekly_best",
                )}
                value={mobileE1rmValue}
                footer={
                  compareActive ? undefined : (
                    <BlockSpanFooter data={mobileE1rmSeries} />
                  )
                }
              >
                <E1rmLiftChart
                  data={mobileE1rmSeries}
                  lift={activeLift}
                  showPr={
                    (chartModes[activeLift] || "weekly_best") === "weekly_best"
                  }
                  blockCompare={compareActive}
                />
              </TrackingChartCard>

              <TrackingChartCard
                title="Tonnage"
                subtitle="Alle varianten · kg × reps"
                value={mobileVolumeValue}
                footer={
                  compareActive ? undefined : (
                    <BlockSpanFooter data={mobileTonnageSeries} />
                  )
                }
              >
                <LiftTonnageChart
                  data={mobileTonnageSeries}
                  lift={activeLift}
                  blockCompare={compareActive}
                />
              </TrackingChartCard>

              <TrackingChartCard
                title="Voorgeschreven volume"
                subtitle={
                  prescribedVolumeMode === "sets"
                    ? "Geplande sets · programma"
                    : "Geplande herhalingen · programma"
                }
                value={mobilePrescribedVolumeValue}
                footer={
                  compareActive ? undefined : (
                    <BlockSpanFooter data={mobilePrescribedVolumeSeries} />
                  )
                }
                controls={
                  <PrescribedVolumeModeToggle
                    value={prescribedVolumeMode}
                    onChange={setPrescribedVolumeMode}
                  />
                }
              >
                <LiftPrescribedVolumeChart
                  data={mobilePrescribedVolumeSeries}
                  lift={activeLift}
                  mode={prescribedVolumeMode}
                  blockCompare={compareActive}
                />
              </TrackingChartCard>

              <TrackingChartCard
                title="Intensity distribution"
                subtitle="% sets vs 1RM toen"
                value={
                  mobileIntensityDist.some((bucket) => {
                    const dual = bucket as {
                      count: number;
                      compareCount?: number;
                    };
                    return dual.count > 0 || (dual.compareCount ?? 0) > 0;
                  })
                    ? `${mobileIntensityDist.reduce((sum, bucket) => {
                        const dual = bucket as {
                          count: number;
                          compareCount?: number;
                        };
                        return sum + dual.count + (dual.compareCount ?? 0);
                      }, 0)} sets`
                    : "—"
                }
                heightClass="h-[200px]"
              >
                <LiftDistributionChart
                  data={mobileIntensityDist}
                  color={LIMITLESS_CHART_COLORS[activeLift]}
                  emptyMessage="Geen intensity data voor deze lift."
                  blockCompare={compareActive}
                />
              </TrackingChartCard>

              <TrackingChartCard
                title="RPE"
                subtitle="Gemiddelde + piek per week"
                value={mobileRpeValue}
                footer={
                  compareActive ? undefined : (
                    <BlockSpanFooter data={mobileRpeSeries} />
                  )
                }
              >
                <LiftRpeChart
                  data={mobileRpeSeries}
                  lift={activeLift}
                  blockCompare={compareActive}
                />
              </TrackingChartCard>
            </>
          ) : null}
        </div>
      </div>

      {/* Desktop classic layout */}
      <div className="hidden space-y-5 md:block">
        {liftFilter === "all" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            {kpis.map((kpi) => (
              <KpiCard
                key={kpi.id}
                label={kpi.label}
                value={kpi.value}
                change={kpi.change}
                changeTone={kpi.changeTone}
                sparkline={kpi.sparkline}
                sparkColor={kpi.sparkColor}
                onClick={() => setExpandedKpi(kpi.id)}
              />
            ))}
          </div>
        ) : null}

        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div
            className="-mx-2 flex min-w-0 flex-1 gap-2 overflow-x-auto px-2 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
            role="tablist"
            aria-label="e1RM lift filter"
          >
            {LIFT_CHART_FILTERS.map((filter) => {
              const isActive = liftFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => applyLiftFilter(filter.id)}
                  className={`app-focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border px-4 py-2 text-[13px] font-medium transition ${
                    isActive
                      ? filter.activeClassName
                      : "border-app-border bg-app-surface text-app-muted hover:bg-app-surface-hover hover:text-app-text"
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <TimeScopeSelect
              period={period}
              blockMetas={blockMetas}
              onChange={setPeriod}
              className="w-full sm:w-auto"
            />
            <CompareBlockSelect
              blockMetas={blockMetas}
              value={compareBlockId}
              onChange={setCompareBlockId}
              className="w-full sm:w-auto"
            />
          </div>
        </div>

        {liftFilter === "all" ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibility.all ? (
              <ChartCard
                title="e1RM — alle lifts"
                supportsOverlay
                overlayMetric={chartOverlays.all}
                onOverlayChange={(overlay) => setChartOverlay("all", overlay)}
                chartMode={chartModes.all}
                onChartModeChange={(mode) => setChartMode("all", mode)}
                axisFooter={
                  <E1rmAllLiftsChartFooter
                    data={combinedData}
                    overlayMetric={chartOverlays.all}
                  />
                }
                onHide={() => hideChart("all")}
                onReset={() => resetChart("all")}
                onExport={() =>
                  exportRowsToCsv(
                    "e1rm-all-lifts.csv",
                    combinedData as unknown as Array<Record<string, unknown>>,
                  )
                }
              >
                <E1rmAllLiftsChart
                  data={combinedData}
                  overlayMetric={chartOverlays.all}
                />
              </ChartCard>
            ) : null}

            <ChartCard
              title="Bodyweight"
              subtitle={
                bwWeeklyTrend
                  ? `BW per week · ${bwWeeklyTrend}`
                  : "BW per programmaweek"
              }
              chartMode={chartModes.bw}
              onChartModeChange={(mode) => setChartMode("bw", mode)}
              axisFooter={
                <BlockSpanFooter
                  data={bwChartData.map((point) => ({
                    blockId: point.blockId,
                    shortBlockLabel: point.shortBlockLabel,
                  }))}
                />
              }
              onExport={() =>
                exportRowsToCsv(
                  "bodyweight.csv",
                  bwChartData as unknown as Array<Record<string, unknown>>,
                )
              }
            >
              <CheckinLineChart
                data={bwChartData}
                color={LIMITLESS_CHART_COLORS.accent}
                name="BW"
                valueSuffix="kg"
              />
            </ChartCard>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-2">
            {renderLiftDetailCharts(liftFilter)}
          </div>
        )}
      </div>

      {expandedKpi && expandedMeta ? (
        <KpiChartModal
          title={expandedMeta.title}
          subtitle={
            expandedKpi === "bodyweight" && bwWeeklyTrend
              ? `${expandedMeta.subtitle} · ${bwWeeklyTrend}`
              : expandedMeta.subtitle
          }
          onClose={closeExpandedKpi}
          controls={
            expandedKpi === "bodyweight" ? (
              <ChartModeSelect
                value={chartModes.bw}
                onChange={(mode) => setChartMode("bw", mode)}
              />
            ) : null
          }
          footer={
            expandedKpi === "bodyweight" ? (
              <BlockSpanFooter
                data={bwChartData.map((point) => ({
                  blockId: point.blockId,
                  shortBlockLabel: point.shortBlockLabel,
                }))}
              />
            ) : expandedKpi === "total" ? (
              <E1rmAllLiftsChartFooter
                data={combinedData}
                overlayMetric={chartOverlays.all}
              />
            ) : (
              <BlockSpanFooter data={liftChartById[expandedKpi]} />
            )
          }
        >
          {expandedKpi === "bodyweight" ? (
            <CheckinLineChart
              data={bwChartData}
              color={LIMITLESS_CHART_COLORS.accent}
              name="BW"
              valueSuffix="kg"
            />
          ) : expandedKpi === "total" ? (
            <E1rmAllLiftsChart
              data={combinedData}
              overlayMetric={chartOverlays.all}
            />
          ) : (
            <E1rmLiftChart
              data={liftChartById[expandedKpi]}
              lift={expandedKpi}
              showPr={
                (chartModes[expandedKpi] || "weekly_best") === "weekly_best"
              }
              overlayMetric={chartOverlays[expandedKpi]}
            />
          )}
        </KpiChartModal>
      ) : null}
    </div>
  );
}
