"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from "recharts";
import { LIMITLESS_CHART_COLORS } from "@/lib/ipfPoints";
import ChartTooltip from "@/components/statistics/dashboard/ChartTooltip";
import { BlockSpanFooter } from "@/components/statistics/dashboard/ChartCard";
import {
  BlockDividers,
  CHART_GRID,
  CHART_MARGIN,
  CHART_MARGIN_DUAL_AXIS,
  CHART_MARGIN_DUAL_AXIS_WITH_PR,
  CHART_MARGIN_WITH_PR,
  bodyweightYAxisProps,
  collectNumericValues,
  computeBodyweightAxisDomain,
  computeNiceDomain,
  computeRpeAxisDomain,
  computeWeightAxisDomain,
  BAR_PROPS,
  createE1rmActiveDot,
  E1RM_TOOLTIP_PROPS,
  LINE_PROPS,
  renderE1rmPrBadge,
  rpeYAxisProps,
  scoreYAxisProps,
  weekAxisProps,
  weightYAxisProps,
  withChartAxisIndex,
} from "@/components/statistics/statisticsChartUi";
import { findE1rmPrIndex, type E1rmChartPoint } from "@/lib/statisticsE1rm";
import type {
  DistributionBucket,
  LiftRpePoint,
  SingleValuePoint,
} from "@/lib/statisticsChartData";
import type { SbdLift } from "@/lib/chatVolumeData";
import {
  getOverlayLabel,
  getOverlaySuffix,
  type ChartOverlayMetric,
  type OverlayChartPoint,
} from "@/lib/statisticsChartOverlay";
import {
  computeAverageWeeklyBwChange,
  formatAverageWeeklyBwChange,
} from "@/lib/statisticsBwTrend";
import {
  BLOCK_COMPARE_SERIES_COLOR,
  type DualDistributionBucket,
  type DualE1rmPoint,
  type DualRpePoint,
  type DualWeekPoint,
} from "@/lib/statisticsBlockCompare";

function overlayUsesScoreAxis(metric: ChartOverlayMetric) {
  return metric === "fatigue" || metric === "recovery";
}

function overlayUsesBodyweightAxis(metric: ChartOverlayMetric) {
  return metric === "bw";
}

function overlayRightAxisProps(
  metric: ChartOverlayMetric,
  data: Array<{ overlayValue?: number | null }>,
) {
  if (overlayUsesScoreAxis(metric)) {
    return scoreYAxisProps();
  }

  const overlayValues = collectNumericValues(
    data as Array<Record<string, unknown>>,
    ["overlayValue"],
  );

  if (overlayUsesBodyweightAxis(metric)) {
    const domain = computeBodyweightAxisDomain(overlayValues, { padRatio: 0.08 });
    return bodyweightYAxisProps(domain);
  }

  const domain = computeWeightAxisDomain(overlayValues, { padRatio: 0.08 });
  return weightYAxisProps(domain);
}

function OverlayTooltip({
  active,
  payload,
  overlayMetric,
  primarySuffix = "kg",
}: {
  active?: boolean;
  payload?: Array<{
    color?: string;
    name?: string;
    dataKey?: string | number;
    value?: number | string;
    payload?: OverlayChartPoint;
  }>;
  overlayMetric: ChartOverlayMetric;
  primarySuffix?: string;
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;
  if (!point) return null;

  const overlaySuffix = getOverlaySuffix(overlayMetric);

  return (
    <div className="rounded-xl border border-app-border bg-app-surface-elevated px-3 py-2.5 shadow-2xl">
      <p className="text-xs font-semibold text-app-text">
        {point.shortBlockLabel} · {point.weekLabel}
      </p>
      {point.date ? (
        <p className="mt-0.5 text-[11px] text-app-muted">{point.date}</p>
      ) : null}
      <div className="mt-2 space-y-1.5">
        {payload.map((entry) => {
          const name = String(entry.name || entry.dataKey || "");
          const suffix =
            entry.dataKey === "overlayValue"
              ? overlaySuffix
                ? ` ${overlaySuffix}`
                : ""
              : primarySuffix
                ? ` ${primarySuffix}`
                : "";

          return (
            <div key={name} className="flex items-center gap-2 text-xs">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || "var(--app-accent)" }}
              />
              <span className="text-app-muted">{name}</span>
              <span className="ml-auto font-medium text-app-text">
                {entry.value}
                {suffix}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const E1RM_ALL_LIFTS_LEGEND_ITEMS = [
  { name: "Squat", color: LIMITLESS_CHART_COLORS.squat },
  { name: "Bench", color: LIMITLESS_CHART_COLORS.bench },
  { name: "Deadlift", color: LIMITLESS_CHART_COLORS.deadlift },
] as const;

export function E1rmAllLiftsChartLegend({
  overlayMetric = "none",
}: {
  overlayMetric?: ChartOverlayMetric;
}) {
  const items: Array<{ name: string; color: string; dashed?: boolean }> = [
    ...E1RM_ALL_LIFTS_LEGEND_ITEMS,
  ];
  if (overlayMetric !== "none") {
    items.push({
      name: getOverlayLabel(overlayMetric),
      color: "#f97316",
      dashed: true,
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pb-0.5 pl-[44px] pr-2 pt-2">
      {items.map((item) => (
        <span
          key={item.name}
          className="inline-flex items-center gap-1.5 text-[11px] text-app-muted"
        >
          <span
            className={`h-0 w-4 shrink-0 border-t-2 ${item.dashed ? "border-dashed" : "border-solid"}`}
            style={{ borderColor: item.color }}
          />
          {item.name}
        </span>
      ))}
    </div>
  );
}

export function E1rmAllLiftsChartFooter({
  data,
  overlayMetric = "none",
}: {
  data: Array<{ blockId: string; shortBlockLabel: string }>;
  overlayMetric?: ChartOverlayMetric;
}) {
  return (
    <>
      <BlockSpanFooter data={data} />
      <E1rmAllLiftsChartLegend overlayMetric={overlayMetric} />
    </>
  );
}

export function E1rmAllLiftsChart({
  data,
  overlayMetric = "none",
}: {
  data: Array<E1rmChartPoint & { overlayValue?: number | null }>;
  overlayMetric?: ChartOverlayMetric;
}) {
  const domain = computeWeightAxisDomain(
    collectNumericValues(data, ["squat", "bench", "deadlift"]),
  );
  const hasOverlay = overlayMetric !== "none";
  const margin = hasOverlay ? CHART_MARGIN_DUAL_AXIS : CHART_MARGIN;
  const chartData = withChartAxisIndex(data);

  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen e1RM data in dit bereik.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={margin}>
        <CartesianGrid {...CHART_GRID} yAxisId="left" />
        <XAxis {...weekAxisProps(data, { hideWeekLabels: true })} />
        <YAxis yAxisId="left" {...weightYAxisProps(domain)} />
        {hasOverlay ? (
          <YAxis
            yAxisId="right"
            orientation="right"
            {...overlayRightAxisProps(overlayMetric, data)}
          />
        ) : null}
        <Tooltip
          {...E1RM_TOOLTIP_PROPS}
          content={
            hasOverlay ? (
              <OverlayTooltip overlayMetric={overlayMetric} />
            ) : (
              <ChartTooltip />
            )
          }
        />
        <BlockDividers data={data} />
        <Line
          yAxisId="left"
          {...LINE_PROPS}
          dataKey="squat"
          name="Squat"
          stroke={LIMITLESS_CHART_COLORS.squat}
          activeDot={createE1rmActiveDot(LIMITLESS_CHART_COLORS.squat)}
        />
        <Line
          yAxisId="left"
          {...LINE_PROPS}
          dataKey="bench"
          name="Bench"
          stroke={LIMITLESS_CHART_COLORS.bench}
          activeDot={createE1rmActiveDot(LIMITLESS_CHART_COLORS.bench)}
        />
        <Line
          yAxisId="left"
          {...LINE_PROPS}
          dataKey="deadlift"
          name="Deadlift"
          stroke={LIMITLESS_CHART_COLORS.deadlift}
          activeDot={createE1rmActiveDot(LIMITLESS_CHART_COLORS.deadlift)}
        />
        {hasOverlay ? (
          <Line
            yAxisId="right"
            {...LINE_PROPS}
            dataKey="overlayValue"
            name={getOverlayLabel(overlayMetric)}
            stroke="#f97316"
            strokeDasharray="5 4"
            activeDot={createE1rmActiveDot("#f97316", getOverlaySuffix(overlayMetric) || "")}
          />
        ) : null}
      </LineChart>
    </ResponsiveContainer>
  );
}

function BlockCompareTooltip({
  active,
  payload,
  valueSuffix = "kg",
}: {
  active?: boolean;
  payload?: Array<{
    color?: string;
    name?: string;
    dataKey?: string | number;
    value?: number | string;
    payload?: DualE1rmPoint | DualWeekPoint;
  }>;
  valueSuffix?: string;
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;
  if (!point) return null;

  const suffix = valueSuffix ? ` ${valueSuffix}` : "";

  return (
    <div className="rounded-xl border border-app-border bg-app-surface-elevated px-3 py-2.5 shadow-2xl">
      <p className="text-xs font-semibold text-app-text">{point.weekLabel}</p>
      <div className="mt-2 space-y-1.5">
        {payload.map((entry) => {
          if (entry.value === null || entry.value === undefined) return null;
          const name = String(entry.name || entry.dataKey || "");
          return (
            <div key={name} className="flex items-center gap-2 text-xs">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || "var(--app-accent)" }}
              />
              <span className="text-app-muted">{name}</span>
              <span className="ml-auto font-medium text-app-text">
                {entry.value}
                {suffix}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function E1rmLiftChart({
  data,
  lift,
  showPr = false,
  overlayMetric = "none",
  blockCompare = false,
}: {
  data: Array<E1rmChartPoint & { overlayValue?: number | null; compareValue?: number | null; seriesPrimaryLabel?: string; seriesCompareLabel?: string }>;
  lift: SbdLift;
  showPr?: boolean;
  overlayMetric?: ChartOverlayMetric;
  blockCompare?: boolean;
}) {
  const compareSample = data[0] as DualE1rmPoint | undefined;
  const hasBlockCompare =
    blockCompare &&
    Boolean(compareSample?.seriesCompareLabel) &&
    data.some(
      (point) =>
        typeof point.value === "number" || typeof point.compareValue === "number",
    );
  const domain = computeWeightAxisDomain(
    collectNumericValues(data, hasBlockCompare ? ["value", "compareValue"] : ["value"]),
  );
  const color = LIMITLESS_CHART_COLORS[lift];
  const hasOverlay = !hasBlockCompare && overlayMetric !== "none";
  const effectiveShowPr = hasBlockCompare ? false : showPr;
  const margin = effectiveShowPr
    ? hasOverlay
      ? CHART_MARGIN_DUAL_AXIS_WITH_PR
      : CHART_MARGIN_WITH_PR
    : hasOverlay
      ? { ...CHART_MARGIN_DUAL_AXIS, top: 28 }
      : { ...CHART_MARGIN, top: 28 };

  const hasLiftValues = data.some((point) => typeof point.value === "number");
  if (!hasLiftValues) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen data voor deze lift.
      </div>
    );
  }

  const prIndex = effectiveShowPr ? findE1rmPrIndex(data) : undefined;
  const chartData = withChartAxisIndex(data);
  const primaryLabel = compareSample?.seriesPrimaryLabel || "e1RM";
  const compareLabel = compareSample?.seriesCompareLabel || "Vergelijk";

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={margin}>
        <CartesianGrid {...CHART_GRID} yAxisId="left" />
        <XAxis {...weekAxisProps(data)} />
        <YAxis yAxisId="left" {...weightYAxisProps(domain)} />
        {hasOverlay ? (
          <YAxis
            yAxisId="right"
            orientation="right"
            {...overlayRightAxisProps(overlayMetric, data)}
          />
        ) : null}
        <Tooltip
          {...E1RM_TOOLTIP_PROPS}
          content={
            hasBlockCompare ? (
              <BlockCompareTooltip />
            ) : hasOverlay ? (
              <OverlayTooltip overlayMetric={overlayMetric} />
            ) : (
              <ChartTooltip />
            )
          }
        />
        {!hasBlockCompare ? <BlockDividers data={data} /> : null}
        {hasBlockCompare ? (
          <Legend
            verticalAlign="bottom"
            height={24}
            iconType="plainline"
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
          />
        ) : null}
        <Line
          yAxisId="left"
          {...LINE_PROPS}
          connectNulls={false}
          dataKey="value"
          name={hasBlockCompare ? primaryLabel : "e1RM"}
          stroke={color}
          activeDot={createE1rmActiveDot(color)}
          dot={
            effectiveShowPr && prIndex !== undefined
              ? (props) => {
                  const { cx, cy, index, payload } = props;
                  if (index !== prIndex || cx === undefined || cy === undefined) {
                    return null;
                  }

                  const value = payload?.value;
                  if (typeof value !== "number") return null;

                  return renderE1rmPrBadge({ cx, cy, value, color });
                }
              : false
          }
        />
        {hasBlockCompare ? (
          <Line
            yAxisId="left"
            {...LINE_PROPS}
            connectNulls={false}
            dataKey="compareValue"
            name={compareLabel}
            stroke={BLOCK_COMPARE_SERIES_COLOR}
            strokeDasharray="6 4"
            activeDot={createE1rmActiveDot(BLOCK_COMPARE_SERIES_COLOR)}
          />
        ) : null}
        {hasOverlay ? (
          <Line
            yAxisId="right"
            {...LINE_PROPS}
            dataKey="overlayValue"
            name={getOverlayLabel(overlayMetric)}
            stroke="#f97316"
            strokeDasharray="5 4"
            activeDot={createE1rmActiveDot("#f97316", getOverlaySuffix(overlayMetric) || "")}
          />
        ) : null}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function GlPointsSbdChart({ data }: { data: E1rmChartPoint[] }) {
  const domain = computeNiceDomain(
    collectNumericValues(data, ["squat", "bench", "deadlift"]),
  );
  const chartData = withChartAxisIndex(data);

  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen GL Points data in dit bereik.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={CHART_MARGIN}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis
          domain={domain}
          tick={{ fill: "var(--app-text-muted)", fontSize: 11 }}
          tickLine={false}
          axisLine={false}
          width={44}
        />
        <Tooltip content={<ChartTooltip valueSuffix="pts" />} />
        <BlockDividers data={data} />
        <Legend
          verticalAlign="bottom"
          height={24}
          iconType="plainline"
          wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
        />
        <Line {...LINE_PROPS} dataKey="squat" name="Squat" stroke={LIMITLESS_CHART_COLORS.squat} />
        <Line {...LINE_PROPS} dataKey="bench" name="Bench" stroke={LIMITLESS_CHART_COLORS.bench} />
        <Line
          {...LINE_PROPS}
          dataKey="deadlift"
          name="Deadlift"
          stroke={LIMITLESS_CHART_COLORS.deadlift}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function GlPointsTotalChart({ data }: { data: E1rmChartPoint[] }) {
  const domain = computeNiceDomain(collectNumericValues(data, ["value"]));
  const chartData = withChartAxisIndex(data);

  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen GL Points data in dit bereik.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={CHART_MARGIN}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis
          domain={domain}
          tick={{ fill: "var(--app-text-muted)", fontSize: 11 }}
          tickLine={false}
          axisLine={false}
          width={44}
        />
        <Tooltip content={<ChartTooltip valueSuffix="pts" />} />
        <BlockDividers data={data} />
        <Line
          {...LINE_PROPS}
          dataKey="value"
          name="GL Points"
          stroke={LIMITLESS_CHART_COLORS.accent}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function CheckinLineChart({
  data,
  color,
  name,
  valueSuffix = "kg",
}: {
  data: SingleValuePoint[];
  color: string;
  name: string;
  valueSuffix?: string;
}) {
  const domain =
    valueSuffix === "kg"
      ? computeBodyweightAxisDomain(collectNumericValues(data, ["value"]), {
          padRatio: 0.05,
        })
      : computeWeightAxisDomain(collectNumericValues(data, ["value"]), {
          minFloor: 0,
        });

  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen data in dit bereik.
      </div>
    );
  }

  const chartData = withChartAxisIndex(data);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={CHART_MARGIN}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis
          {...(valueSuffix === "kg"
            ? bodyweightYAxisProps(domain)
            : weightYAxisProps(domain))}
        />
        <Tooltip content={<ChartTooltip valueSuffix={valueSuffix} />} />
        <BlockDividers data={data} />
        <Line {...LINE_PROPS} dataKey="value" name={name} stroke={color} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function LiftPrescribedVolumeChart({
  data,
  lift,
  mode,
  blockCompare = false,
}: {
  data: Array<SingleValuePoint & { compareValue?: number | null; seriesPrimaryLabel?: string; seriesCompareLabel?: string }>;
  lift: SbdLift;
  mode: "sets" | "reps";
  blockCompare?: boolean;
}) {
  const color = LIMITLESS_CHART_COLORS[lift];
  const dual = data[0] as DualWeekPoint | undefined;
  const hasBlockCompare =
    blockCompare &&
    Boolean(dual?.seriesCompareLabel) &&
    data.some(
      (point) =>
        (typeof point.value === "number" && point.value > 0) ||
        (typeof point.compareValue === "number" && point.compareValue > 0),
    );
  const hasValues = data.some(
    (point) =>
      (typeof point.value === "number" && point.value > 0) ||
      (typeof point.compareValue === "number" && point.compareValue > 0),
  );
  const valueSuffix = mode === "sets" ? "sets" : "herh.";
  const seriesName = mode === "sets" ? "Sets" : "Herhalingen";

  if (!hasValues) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen voorgeschreven volume voor deze lift.
      </div>
    );
  }

  const domain = computeNiceDomain(
    collectNumericValues(data, hasBlockCompare ? ["value", "compareValue"] : ["value"]),
    { minFloor: 0 },
  );
  const chartData = withChartAxisIndex(data);
  const primaryLabel = dual?.seriesPrimaryLabel || seriesName;
  const compareLabel = dual?.seriesCompareLabel || "Vergelijk";

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={chartData} margin={CHART_MARGIN} barCategoryGap={hasBlockCompare ? "24%" : "18%"}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis {...weightYAxisProps(domain)} />
        <Tooltip
          {...E1RM_TOOLTIP_PROPS}
          content={
            hasBlockCompare ? (
              <BlockCompareTooltip valueSuffix={valueSuffix} />
            ) : (
              <ChartTooltip valueSuffix={valueSuffix} />
            )
          }
        />
        {hasBlockCompare ? (
          <Legend
            verticalAlign="bottom"
            height={24}
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
          />
        ) : null}
        {!hasBlockCompare ? <BlockDividers data={data} /> : null}
        <Bar
          {...BAR_PROPS}
          dataKey="value"
          name={hasBlockCompare ? primaryLabel : seriesName}
          fill={color}
          radius={[4, 4, 0, 0]}
          maxBarSize={hasBlockCompare ? 28 : 40}
        />
        {hasBlockCompare ? (
          <Bar
            {...BAR_PROPS}
            dataKey="compareValue"
            name={compareLabel}
            fill={BLOCK_COMPARE_SERIES_COLOR}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
        ) : null}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LiftTonnageChart({
  data,
  lift,
  blockCompare = false,
}: {
  data: Array<SingleValuePoint & { compareValue?: number | null; seriesPrimaryLabel?: string; seriesCompareLabel?: string }>;
  lift: SbdLift;
  blockCompare?: boolean;
}) {
  const color = LIMITLESS_CHART_COLORS[lift];
  const dual = data[0] as DualWeekPoint | undefined;
  const hasBlockCompare =
    blockCompare &&
    Boolean(dual?.seriesCompareLabel) &&
    data.some(
      (point) =>
        (typeof point.value === "number" && point.value > 0) ||
        (typeof point.compareValue === "number" && point.compareValue > 0),
    );
  const hasValues = data.some(
    (point) =>
      (typeof point.value === "number" && point.value > 0) ||
      (typeof point.compareValue === "number" && point.compareValue > 0),
  );

  if (!hasValues) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen tonnage data voor deze lift.
      </div>
    );
  }

  const domain = computeWeightAxisDomain(
    collectNumericValues(data, hasBlockCompare ? ["value", "compareValue"] : ["value"]),
    { minFloor: 0 },
  );
  const chartData = withChartAxisIndex(data);
  const primaryLabel = dual?.seriesPrimaryLabel || "Tonnage";
  const compareLabel = dual?.seriesCompareLabel || "Vergelijk";

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={chartData} margin={CHART_MARGIN} barCategoryGap={hasBlockCompare ? "24%" : "18%"}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis {...weightYAxisProps(domain)} />
        <Tooltip
          {...E1RM_TOOLTIP_PROPS}
          content={
            hasBlockCompare ? (
              <BlockCompareTooltip valueSuffix="kg" />
            ) : (
              <ChartTooltip valueSuffix="kg" />
            )
          }
        />
        {hasBlockCompare ? (
          <Legend
            verticalAlign="bottom"
            height={24}
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
          />
        ) : null}
        {!hasBlockCompare ? <BlockDividers data={data} /> : null}
        <Bar
          {...BAR_PROPS}
          dataKey="value"
          name={hasBlockCompare ? primaryLabel : "Tonnage"}
          fill={color}
          radius={[4, 4, 0, 0]}
          maxBarSize={hasBlockCompare ? 28 : 40}
        />
        {hasBlockCompare ? (
          <Bar
            {...BAR_PROPS}
            dataKey="compareValue"
            name={compareLabel}
            fill={BLOCK_COMPARE_SERIES_COLOR}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
        ) : null}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LiftRpeChart({
  data,
  lift,
  blockCompare = false,
}: {
  data: Array<LiftRpePoint & { compareAverageRpe?: number | null; comparePeakRpe?: number | null; seriesPrimaryLabel?: string; seriesCompareLabel?: string }>;
  lift: SbdLift;
  blockCompare?: boolean;
}) {
  const peakColor = LIMITLESS_CHART_COLORS[lift];
  const avgColor = LIMITLESS_CHART_COLORS.accent;
  const dual = data[0] as DualRpePoint | undefined;
  const hasBlockCompare =
    blockCompare &&
    Boolean(dual?.seriesCompareLabel) &&
    data.some(
      (point) =>
        (typeof point.averageRpe === "number" && point.averageRpe > 0) ||
        (typeof point.peakRpe === "number" && point.peakRpe > 0) ||
        (typeof point.compareAverageRpe === "number" &&
          point.compareAverageRpe > 0) ||
        (typeof point.comparePeakRpe === "number" && point.comparePeakRpe > 0),
    );
  const hasValues = data.some(
    (point) =>
      (typeof point.averageRpe === "number" && point.averageRpe > 0) ||
      (typeof point.peakRpe === "number" && point.peakRpe > 0) ||
      (typeof point.compareAverageRpe === "number" &&
        point.compareAverageRpe > 0) ||
      (typeof point.comparePeakRpe === "number" && point.comparePeakRpe > 0),
  );

  if (!hasValues) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        Geen atleet-RPE voor deze lift.
      </div>
    );
  }

  const rpeKeys = hasBlockCompare
    ? ["averageRpe", "peakRpe", "compareAverageRpe", "comparePeakRpe"]
    : ["averageRpe", "peakRpe"];
  const values = collectNumericValues(
    data as unknown as Array<Record<string, unknown>>,
    rpeKeys,
  );
  const domain = computeRpeAxisDomain(values);
  const chartData = withChartAxisIndex(data);
  const primaryShort = dual?.seriesPrimaryLabel || "Primair";
  const compareShort = dual?.seriesCompareLabel || "Vergelijk";

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={CHART_MARGIN}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis {...rpeYAxisProps(domain)} />
        <Tooltip content={<ChartTooltip valueSuffix="" />} />
        <Legend
          verticalAlign="top"
          align="right"
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 11, color: "var(--app-text-muted)", paddingBottom: 4 }}
        />
        {!hasBlockCompare ? <BlockDividers data={data} /> : null}
        <Line
          type="monotone"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
          strokeWidth={2}
          isAnimationActive={false}
          animationDuration={0}
          connectNulls={false}
          dataKey="averageRpe"
          name={hasBlockCompare ? `${primaryShort} · gem.` : "Gem. RPE"}
          stroke={avgColor}
        />
        <Line
          type="monotone"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
          strokeWidth={2}
          isAnimationActive={false}
          animationDuration={0}
          connectNulls={false}
          dataKey="peakRpe"
          name={hasBlockCompare ? `${primaryShort} · piek` : "Piek RPE"}
          stroke={peakColor}
        />
        {hasBlockCompare ? (
          <>
            <Line
              type="monotone"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              strokeWidth={2}
              isAnimationActive={false}
              animationDuration={0}
              connectNulls={false}
              dataKey="compareAverageRpe"
              name={`${compareShort} · gem.`}
              stroke={BLOCK_COMPARE_SERIES_COLOR}
              strokeDasharray="6 4"
            />
            <Line
              type="monotone"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              strokeWidth={2}
              isAnimationActive={false}
              animationDuration={0}
              connectNulls={false}
              dataKey="comparePeakRpe"
              name={`${compareShort} · piek`}
              stroke={BLOCK_COMPARE_SERIES_COLOR}
            />
          </>
        ) : null}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function LiftDistributionChart({
  data,
  color,
  emptyMessage = "Geen data voor deze verdeling.",
  blockCompare = false,
}: {
  data: Array<DistributionBucket & { comparePercent?: number; compareCount?: number; seriesPrimaryLabel?: string; seriesCompareLabel?: string }>;
  color: string;
  emptyMessage?: string;
  blockCompare?: boolean;
}) {
  const dual = data[0] as DualDistributionBucket | undefined;
  const hasBlockCompare =
    blockCompare &&
    Boolean(dual?.seriesCompareLabel) &&
    data.some((bucket) => bucket.count > 0 || (bucket.compareCount ?? 0) > 0);
  const total = data.reduce((sum, bucket) => sum + bucket.count, 0);
  const compareTotal = data.reduce(
    (sum, bucket) => sum + (bucket.compareCount ?? 0),
    0,
  );

  if (total <= 0 && compareTotal <= 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-app-muted">
        {emptyMessage}
      </div>
    );
  }

  const primaryLabel = dual?.seriesPrimaryLabel || "Primair";
  const compareLabel = dual?.seriesCompareLabel || "Vergelijk";

  if (hasBlockCompare) {
    return (
      <div className="flex h-full flex-col justify-center gap-3 px-1 py-1">
        {data.map((bucket) => (
          <div key={bucket.id} className="space-y-1.5">
            <span className="text-xs font-medium text-app-muted">{bucket.label}</span>
            <div className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2">
              <span className="truncate text-[11px] text-app-subtle">{primaryLabel}</span>
              <div className="h-2 min-w-0 overflow-hidden rounded-full bg-app-surface-muted">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, bucket.percent))}%`,
                    backgroundColor: color,
                  }}
                />
              </div>
              <span className="text-xs font-medium tabular-nums text-app-text">
                {bucket.percent}%
              </span>
            </div>
            <div className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2">
              <span className="truncate text-[11px] text-app-subtle">{compareLabel}</span>
              <div className="h-2 min-w-0 overflow-hidden rounded-full bg-app-surface-muted">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, bucket.comparePercent ?? 0))}%`,
                    backgroundColor: BLOCK_COMPARE_SERIES_COLOR,
                  }}
                />
              </div>
              <span className="text-xs font-medium tabular-nums text-app-text">
                {bucket.comparePercent ?? 0}%
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col justify-center gap-2.5 px-1 py-1">
      {data.map((bucket) => (
        <div
          key={bucket.id}
          className="grid grid-cols-[3.25rem_minmax(0,1fr)_2.5rem] items-center gap-2 sm:grid-cols-[3.75rem_minmax(0,1fr)_2.75rem]"
        >
          <span className="text-right text-xs tabular-nums text-app-muted">
            {bucket.label}
          </span>
          <div className="h-2.5 min-w-0 overflow-hidden rounded-full bg-app-surface-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(0, Math.min(100, bucket.percent))}%`,
                backgroundColor: color,
              }}
            />
          </div>
          <span className="text-xs font-medium tabular-nums text-app-text">
            {bucket.percent}%
          </span>
        </div>
      ))}
    </div>
  );
}

export function MiniMetricChart({
  series,
  color,
  type,
}: {
  series: number[];
  color: string;
  type: "bar" | "line" | "area";
}) {
  const data = series.map((value, index) => ({ index, value }));

  if (data.length === 0) {
    return (
      <div className="flex h-[88px] items-center justify-center text-xs text-app-muted">
        Geen data
      </div>
    );
  }

  return (
    <div className="h-[88px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        {type === "bar" ? (
          <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Bar
              {...BAR_PROPS}
              dataKey="value"
              fill={color}
              radius={[3, 3, 0, 0]}
            />
          </BarChart>
        ) : type === "area" ? (
          <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Area
              type="monotone"
              dataKey="value"
              stroke={color}
              fill={color}
              fillOpacity={0.12}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
              animationDuration={0}
            />
          </AreaChart>
        ) : (
          <LineChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Line
              {...LINE_PROPS}
              dataKey="value"
              stroke={color}
              dot={series.length <= 8}
              activeDot={false}
            />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
