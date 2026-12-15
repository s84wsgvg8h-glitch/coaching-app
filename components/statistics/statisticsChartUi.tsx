"use client";

import { ReferenceLine } from "recharts";
import type { WeekChartPoint } from "@/lib/statisticsChartData";

export const CHART_MARGIN = { top: 10, right: 12, left: 0, bottom: 4 };

export const CHART_MARGIN_DUAL_AXIS = { top: 10, right: 44, left: 0, bottom: 0 };

export const CHART_GRID = {
  horizontal: true,
  vertical: false,
  /** Align horizontal lines with YAxis tick values (Recharts 3 default is false). */
  syncWithTicks: true,
  stroke: "var(--app-border)",
  strokeWidth: 1,
};

const WEIGHT_STEPS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100];
const COUNT_STEPS = [1, 2, 5, 10, 15, 20, 25, 50];
const BODYWEIGHT_STEPS = [0.5, 1, 2, 2.5, 5, 10];
/** Fine steps so RPE (~5–9) snaps without collapsing to a weight-style 0–10/±10 range. */
const RPE_STEPS = [0.5, 1, 1.5, 2, 2.5];
const RPE_EMPTY_DOMAIN: [number, number] = [0, 10];

/** Fixed horizontal gridline count for all stats Y-axes (min…max inclusive). */
export const Y_AXIS_TICK_COUNT = 5;

export type WeekAxisPoint = {
  weekKey: string;
  weekLabel: string;
  blockId?: string;
};

export type IndexedWeekAxisPoint<T extends WeekAxisPoint = WeekAxisPoint> = T & {
  axisIndex: number;
};

export function withChartAxisIndex<T extends WeekAxisPoint>(
  data: T[],
): Array<IndexedWeekAxisPoint<T>> {
  return data.map((point, index) => ({ ...point, axisIndex: index }));
}

function buildAxisTickIndices(dataLength: number) {
  const interval =
    dataLength <= 10
      ? 0
      : dataLength <= 18
        ? 1
        : dataLength <= 28
          ? 2
          : Math.ceil(dataLength / 12) - 1;

  const ticks: number[] = [];
  for (let index = 0; index < dataLength; index += interval + 1) {
    ticks.push(index);
  }

  if (dataLength > 0 && ticks[ticks.length - 1] !== dataLength - 1) {
    ticks.push(dataLength - 1);
  }

  return ticks;
}

export function formatWeekAxisTickLabel(
  point: (WeekAxisPoint & { shortBlockLabel?: string }) | undefined,
) {
  if (!point?.weekLabel) return "";
  const blockNumber = point.shortBlockLabel?.match(/block\s*(\d+)/i)?.[1];
  if (blockNumber) {
    return `B${blockNumber}·${point.weekLabel}`;
  }
  return point.weekLabel;
}

export type WeekAxisPropsOptions = {
  /** Hide sparse week tick labels (block bands + external legend carry context). */
  hideWeekLabels?: boolean;
};

export function weekAxisProps(
  data: WeekAxisPoint[],
  options?: WeekAxisPropsOptions,
) {
  const ticks = buildAxisTickIndices(data.length);
  const useBlockAwareTicks = data.length > 10;

  const base = {
    dataKey: "axisIndex" as const,
    type: "number" as const,
    domain: [0, Math.max(0, data.length - 1)] as [number, number],
    tickLine: false as const,
    axisLine: false as const,
  };

  if (options?.hideWeekLabels) {
    return {
      ...base,
      ticks: [] as number[],
      tick: false as const,
      tickFormatter: () => "",
      height: 1,
    };
  }

  return {
    ...base,
    ticks,
    tickFormatter: (value: number) =>
      useBlockAwareTicks
        ? formatWeekAxisTickLabel(
            data[value] as WeekAxisPoint & { shortBlockLabel?: string },
          )
        : (data[value]?.weekLabel ?? ""),
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    height: 24,
  };
}

export function collectNumericValues(
  data: Array<Record<string, unknown>>,
  keys: string[],
) {
  const values: number[] = [];

  for (const row of data) {
    for (const key of keys) {
      const value = row[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        values.push(value);
      }
    }
  }

  return values;
}

function pickNiceStep(rawStep: number, steps: number[]) {
  for (const step of steps) {
    if (step >= rawStep - 1e-9) return step;
  }
  return steps[steps.length - 1]!;
}

/**
 * Expand [low, high] to a nice domain with exactly `tickCount` ticks
 * (tickCount - 1 equal nice steps). Guarantees sibling charts share grid density.
 */
export function snapDomainToFixedTicks(
  low: number,
  high: number,
  steps: number[],
  tickCount = Y_AXIS_TICK_COUNT,
  options?: { minFloor?: number; maxCeil?: number },
): [number, number] {
  const intervals = Math.max(1, tickCount - 1);
  const span = Math.max(high - low, steps[0] ?? 1);
  const step = pickNiceStep(span / intervals, steps);

  let domainMax = Math.ceil(high / step) * step;
  let domainMin = domainMax - step * intervals;

  if (domainMin > low) {
    domainMin = Math.floor(low / step) * step;
    domainMax = domainMin + step * intervals;
  }

  if (domainMax < high) {
    domainMax = Math.ceil(high / step) * step;
    domainMin = domainMax - step * intervals;
  }

  if (options?.minFloor !== undefined && domainMin < options.minFloor) {
    domainMin = options.minFloor;
    domainMax = domainMin + step * intervals;
    if (domainMax < high) {
      domainMax = Math.ceil(high / step) * step;
      // Keep fixed interval count even when floor clamps the bottom.
      domainMin = domainMax - step * intervals;
      if (domainMin < options.minFloor) {
        domainMin = options.minFloor;
        domainMax = domainMin + step * intervals;
      }
    }
  }

  if (options?.maxCeil !== undefined && domainMax > options.maxCeil) {
    domainMax = options.maxCeil;
    domainMin = domainMax - step * intervals;
  }

  if (domainMax <= domainMin) {
    return [domainMin, domainMin + step * intervals];
  }

  return [
    Math.round(domainMin * 1000) / 1000,
    Math.round(domainMax * 1000) / 1000,
  ];
}

export function computeWeightAxisDomain(
  values: number[],
  options?: {
    minFloor?: number;
    maxCeil?: number;
    padRatio?: number;
    steps?: number[];
  },
): [number, number] {
  const padRatio = options?.padRatio ?? 0.1;
  const steps = options?.steps ?? WEIGHT_STEPS;

  if (values.length === 0) {
    const floor = options?.minFloor ?? 0;
    return [floor, floor + (steps[2] ?? steps[0] ?? 20) * (Y_AXIS_TICK_COUNT - 1)];
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.max(Math.abs(max) * 0.12, 10);
  const pad = span * padRatio;

  let low = min - pad;
  let high = max + pad;

  if (options?.minFloor !== undefined) {
    low = Math.max(options.minFloor, low);
  }

  if (options?.maxCeil !== undefined) {
    high = Math.min(options.maxCeil, high);
  }

  return snapDomainToFixedTicks(low, high, steps, Y_AXIS_TICK_COUNT, {
    minFloor: options?.minFloor,
    maxCeil: options?.maxCeil,
  });
}

export function computeBodyweightAxisDomain(
  values: number[],
  options?: { padRatio?: number },
) {
  return computeWeightAxisDomain(values, {
    padRatio: options?.padRatio ?? 0.05,
    steps: BODYWEIGHT_STEPS,
  });
}

/**
 * RPE Y-domain fitted to avg/peak series (nulls ignored via collectNumericValues).
 * Empty data → [0, 10]. Otherwise pad + snap to 5 ticks; do not force full 0–10.
 */
export function computeRpeAxisDomain(
  values: number[],
  options?: { padRatio?: number },
): [number, number] {
  if (values.length === 0) {
    return [...RPE_EMPTY_DOMAIN];
  }

  return computeWeightAxisDomain(values, {
    padRatio: options?.padRatio ?? 0.12,
    steps: RPE_STEPS,
    // Soft floor only — RPE is never negative; avoids mid-chart zero from coarse steps.
    minFloor: 0,
  });
}

export function rpeYAxisProps(domain: [number, number]) {
  const ticks = buildAxisTicks(domain);
  const step = ticks.length > 1 ? Math.abs(ticks[1]! - ticks[0]!) : 1;

  return {
    width: 36,
    domain,
    ticks,
    allowDecimals: step < 1 || !Number.isInteger(step),
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    axisLine: false,
    tickLine: false,
  };
}

/** Always returns exactly `tickCount` values from domain min → max. */
export function buildAxisTicks(
  domain: [number, number],
  tickCount = Y_AXIS_TICK_COUNT,
) {
  const [min, max] = domain;
  const intervals = Math.max(1, tickCount - 1);
  const step = (max - min) / intervals;
  const ticks: number[] = [];

  for (let index = 0; index < tickCount; index++) {
    const value = min + step * index;
    ticks.push(Math.round(value * 1000) / 1000);
  }

  ticks[0] = min;
  ticks[tickCount - 1] = max;
  return ticks;
}

export function weightYAxisProps(domain: [number, number]) {
  return {
    width: 44,
    domain,
    ticks: buildAxisTicks(domain),
    allowDecimals: false,
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    axisLine: false,
    tickLine: false,
  };
}

export function computeNiceDomain(
  values: number[],
  options?: { minFloor?: number; maxCeil?: number; padRatio?: number },
): [number, number] {
  return computeWeightAxisDomain(values, options);
}

type ChartTooltipRow = {
  color?: string;
  label: string;
  value: string;
};

export function StatisticsChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    color?: string;
    name?: string;
    dataKey?: string | number;
    value?: number | string;
    payload?: WeekChartPoint;
  }>;
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload as WeekChartPoint | undefined;
  if (!point) return null;

  const rows: ChartTooltipRow[] = payload
    .filter((entry) => entry.value !== null && entry.value !== undefined)
    .map((entry) => ({
      color: entry.color,
      label: String(entry.name || entry.dataKey || ""),
      value: String(entry.value),
    }));

  if (rows.length === 0) return null;

  return (
    <div className="rounded-xl border border-app-border bg-app-surface-elevated px-3 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
      <p className="text-xs font-semibold text-app-text">
        {point.shortBlockLabel} · {point.weekLabel}
      </p>
      <div className="mt-1.5 space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2 text-xs">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: row.color || "var(--app-accent)" }}
            />
            <span className="text-app-muted">{row.label}</span>
            <span className="ml-auto font-medium text-app-text">{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Shared Line props — no mount/update animation (instant jump on filter change). */
export const LINE_PROPS = {
  type: "monotone" as const,
  dot: false,
  activeDot: { r: 4, strokeWidth: 0 },
  connectNulls: true,
  strokeWidth: 2,
  isAnimationActive: false,
  animationDuration: 0,
} as const;

/** Shared Bar props — same instant behavior as lines. */
export const BAR_PROPS = {
  isAnimationActive: false,
  animationDuration: 0,
} as const;

/** Shared Tooltip props so hover values stay visible (not clipped / empty). */
export const E1RM_TOOLTIP_PROPS = {
  filterNull: true,
  isAnimationActive: false,
  allowEscapeViewBox: { x: true, y: true } as const,
  wrapperStyle: { zIndex: 30, outline: "none" } as const,
  cursor: { stroke: "var(--app-text-muted)", strokeWidth: 1, strokeDasharray: "4 4" },
};

const ACTIVE_VALUE_LABEL_HEIGHT = 22;

/**
 * Hover active-dot with the numeric value beside the point.
 * Used so every non-null step shows data next to the bullet (not only some weeks).
 */
export function renderActiveValueDot({
  cx,
  cy,
  value,
  color,
  suffix = "kg",
}: {
  cx?: number;
  cy?: number;
  value?: number | string | null;
  color?: string;
  suffix?: string;
}) {
  if (cx === undefined || cy === undefined) return null;

  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(numeric)) return null;

  const rounded = Math.round(numeric * 10) / 10;
  const label = suffix ? `${rounded} ${suffix}` : String(rounded);
  const boxW = Math.max(48, 12 + label.length * 6.5);
  const gap = 10;
  // Prefer right of the point; flip left when near the right edge of a typical card.
  const placeLeft = cx > 260;
  const x = placeLeft ? cx - gap - boxW : cx + gap;
  const y = cy - ACTIVE_VALUE_LABEL_HEIGHT / 2;

  return (
    <g style={{ pointerEvents: "none" }}>
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill={color || "var(--app-accent)"}
        stroke="var(--app-surface-elevated)"
        strokeWidth={2}
      />
      <foreignObject x={x} y={y} width={boxW} height={ACTIVE_VALUE_LABEL_HEIGHT}>
        <div className="flex h-full w-full items-center justify-center rounded-md border border-app-border bg-app-surface-elevated px-1.5 text-[10px] font-semibold leading-none text-app-text shadow-[0_8px_20px_rgba(0,0,0,0.35)]">
          <span className="whitespace-nowrap">{label}</span>
        </div>
      </foreignObject>
    </g>
  );
}

export function createE1rmActiveDot(color: string, suffix = "kg") {
  return function E1rmActiveDot(props: {
    cx?: number;
    cy?: number;
    value?: unknown;
    dataKey?: unknown;
    payload?: Record<string, unknown>;
  }) {
    const key =
      typeof props.dataKey === "string" || typeof props.dataKey === "number"
        ? String(props.dataKey)
        : "value";
    const fromPayload = props.payload?.[key];
    const direct = props.value;
    const value =
      typeof direct === "number" || typeof direct === "string"
        ? direct
        : typeof fromPayload === "number" || typeof fromPayload === "string"
          ? fromPayload
          : null;

    return renderActiveValueDot({
      cx: props.cx,
      cy: props.cy,
      value,
      color,
      suffix,
    });
  };
}

export function computeCountAxisDomain(values: number[]): [number, number] {
  if (values.length === 0) {
    return [0, COUNT_STEPS[0]! * (Y_AXIS_TICK_COUNT - 1)];
  }

  const max = Math.max(0, ...values);
  const paddedMax = max * 1.08 || COUNT_STEPS[0]!;
  const [, domainMax] = snapDomainToFixedTicks(
    0,
    paddedMax,
    COUNT_STEPS,
    Y_AXIS_TICK_COUNT,
    { minFloor: 0 },
  );

  return [0, domainMax];
}

export function countYAxisProps(domain: [number, number]) {
  return {
    width: 44,
    domain,
    ticks: buildAxisTicks(domain),
    allowDecimals: false,
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    axisLine: false,
    tickLine: false,
  };
}

export function getBlockEndBoundaryIndices(
  data: Array<{ blockId: string }>,
) {
  const indices: number[] = [];

  for (let index = 0; index < data.length - 1; index += 1) {
    if (data[index + 1]?.blockId !== data[index]?.blockId) {
      indices.push(index);
    }
  }

  return indices;
}

/** @deprecated Use getBlockEndBoundaryIndices */
export function getBlockEndBoundaryKeys(
  data: Array<{ blockId: string; weekKey: string }>,
) {
  return getBlockEndBoundaryIndices(data).map((index) => data[index]!.weekKey);
}

/** @deprecated Use getBlockEndBoundaryIndices */
export function getBlockEndBoundaryLabels(
  data: Array<{ blockId: string; weekKey: string }>,
) {
  return getBlockEndBoundaryKeys(data);
}

/** @deprecated Use getBlockEndBoundaryIndices */
export function getBlockBoundaryLabels(
  data: Array<{ blockId: string; weekKey: string }>,
) {
  return getBlockEndBoundaryKeys(data);
}

export function BlockDividers({
  data,
}: {
  data: Array<{ blockId: string }>;
}) {
  const indices = getBlockEndBoundaryIndices(data);

  return (
    <>
      {indices.map((index) => (
        <ReferenceLine
          key={index}
          x={index}
          stroke={CHART_GRID.stroke}
          strokeWidth={CHART_GRID.strokeWidth}
          strokeDasharray="4 4"
        />
      ))}
    </>
  );
}

export function bodyweightYAxisProps(domain: [number, number]) {
  const ticks = buildAxisTicks(domain);
  const step = ticks.length > 1 ? Math.abs(ticks[1]! - ticks[0]!) : 1;

  return {
    width: 44,
    domain,
    ticks,
    allowDecimals: step < 1,
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    axisLine: false,
    tickLine: false,
  };
}

export function scoreYAxisProps(domain: [number, number] = [0, 100]) {
  return {
    width: 44,
    domain,
    ticks: [0, 25, 50, 75, 100],
    allowDecimals: false,
    tick: { fontSize: 10, fill: "var(--app-text-muted)" },
    axisLine: false,
    tickLine: false,
  };
}

/** Extra right inset so peak PR badges near the last week stay fully visible. */
export const CHART_MARGIN_WITH_PR = {
  ...CHART_MARGIN,
  top: 28,
  right: 36,
} as const;

export const CHART_MARGIN_DUAL_AXIS_WITH_PR = {
  ...CHART_MARGIN_DUAL_AXIS,
  top: 28,
  right: Math.max(CHART_MARGIN_DUAL_AXIS.right, 36),
} as const;

const PR_BADGE_WIDTH = 64;
const PR_BADGE_HEIGHT = 26;

/**
 * Peak e1RM badge centered horizontally above the peak dot.
 * Top/right chart margins (CHART_MARGIN_WITH_PR) leave room so early/late peaks
 * are not clipped by Recharts’ plot clipPath.
 */
export function renderE1rmPrBadge({
  cx,
  cy,
  value,
  color,
}: {
  cx: number;
  cy: number;
  value: number;
  color: string;
}) {
  const x = cx - PR_BADGE_WIDTH / 2;
  const y = cy - PR_BADGE_HEIGHT - 10;

  return (
    <g style={{ pointerEvents: "none" }}>
      <circle cx={cx} cy={cy} r={4} fill={color} />
      <foreignObject x={x} y={y} width={PR_BADGE_WIDTH} height={PR_BADGE_HEIGHT}>
        <div className="flex h-full w-full items-center justify-center rounded-full border border-app-border bg-app-surface-elevated px-2 text-[10px] font-semibold leading-none text-app-text shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
          <span className="whitespace-nowrap">🏆 {value}</span>
        </div>
      </foreignObject>
    </g>
  );
}
