"use client";

import type { ReactNode } from "react";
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
} from "recharts";
import { LIMITLESS_CHART_COLORS } from "@/lib/ipfPoints";
import type { CombinedE1rmPoint, SingleValuePoint } from "@/lib/statisticsChartData";
import type { SbdLift } from "@/lib/chatVolumeData";
import { findE1rmPrIndex } from "@/lib/statisticsE1rm";
import {
  BlockDividers,
  CHART_GRID,
  CHART_MARGIN,
  CHART_MARGIN_WITH_PR,
  collectNumericValues,
  computeWeightAxisDomain,
  BAR_PROPS,
  createE1rmActiveDot,
  E1RM_TOOLTIP_PROPS,
  LINE_PROPS,
  renderE1rmPrBadge,
  StatisticsChartTooltip,
  weekAxisProps,
  weightYAxisProps,
  withChartAxisIndex,
} from "@/components/statistics/statisticsChartUi";

export function Sparkline({
  data,
  color,
  variant = "line",
}: {
  data: number[];
  color: string;
  variant?: "line" | "bar";
}) {
  if (data.length === 0) {
    return <div className="h-10" />;
  }

  const chartData = data.map((value, index) => ({ index, value }));

  return (
    <div className="h-10 w-full">
      <ResponsiveContainer width="100%" height="100%">
        {variant === "bar" ? (
          <BarChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Bar
              {...BAR_PROPS}
              dataKey="value"
              fill={color}
              radius={[2, 2, 0, 0]}
            />
          </BarChart>
        ) : (
          <LineChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Line
              {...LINE_PROPS}
              dataKey="value"
              stroke={color}
              activeDot={false}
            />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function CombinedE1rmChart({ data }: { data: CombinedE1rmPoint[] }) {
  const domain = computeWeightAxisDomain(
    collectNumericValues(data, ["squat", "bench", "deadlift"]),
  );
  const chartData = withChartAxisIndex(data);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={CHART_MARGIN}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis {...weightYAxisProps(domain)} />
        <Tooltip content={<StatisticsChartTooltip />} />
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

export function LiftE1rmChart({
  data,
  lift,
  showPr = false,
}: {
  data: SingleValuePoint[];
  lift: SbdLift;
  showPr?: boolean;
}) {
  const domain = computeWeightAxisDomain(collectNumericValues(data, ["value"]));
  const color = LIMITLESS_CHART_COLORS[lift];

  const prIndex = showPr ? findE1rmPrIndex(data) : undefined;
  const chartData = withChartAxisIndex(data);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={chartData}
        margin={showPr ? CHART_MARGIN_WITH_PR : { ...CHART_MARGIN, top: 28 }}
      >
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...weekAxisProps(data)} />
        <YAxis {...weightYAxisProps(domain)} />
        <Tooltip
          {...E1RM_TOOLTIP_PROPS}
          content={<StatisticsChartTooltip />}
          formatter={(value) => [`${value} kg`, "e1RM"]}
        />
        <BlockDividers data={data} />
        <Line
          {...LINE_PROPS}
          dataKey="value"
          name="e1RM"
          stroke={color}
          activeDot={createE1rmActiveDot(color)}
          dot={
            showPr && prIndex !== undefined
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
      </LineChart>
    </ResponsiveContainer>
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

export function OverviewMetricCard({
  title,
  value,
  change,
  changeTone = "up",
  children,
}: {
  title: string;
  value: string;
  change: string;
  changeTone?: "up" | "down" | "neutral";
  children: ReactNode;
}) {
  const toneClass =
    changeTone === "up"
      ? "text-emerald-400"
      : changeTone === "down"
        ? "text-red-400"
        : "text-app-muted";

  return (
    <div className="rounded-2xl border border-app-border bg-app-surface p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-app-muted">
        {title}
      </p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <p className="text-[22px] font-semibold leading-none tracking-tight text-app-text">{value}</p>
          <p className={`mt-1 text-xs font-medium ${toneClass}`}>{change}</p>
        </div>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}
