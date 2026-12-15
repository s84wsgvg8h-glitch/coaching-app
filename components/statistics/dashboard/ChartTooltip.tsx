"use client";

import type { E1rmChartPoint } from "@/lib/statisticsE1rm";

type TooltipEntry = {
  color?: string;
  name?: string;
  dataKey?: string | number;
  value?: number | string | null;
  payload?: E1rmChartPoint & Record<string, unknown>;
};

type TooltipRow = {
  color?: string;
  name: string;
  value: number;
};

function isPlottableValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export default function ChartTooltip({
  active,
  payload,
  valueSuffix = "kg",
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  valueSuffix?: string;
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;
  if (!point) return null;

  const rows: TooltipRow[] = [];
  for (const entry of payload) {
    const key = entry.dataKey != null ? String(entry.dataKey) : "value";
    const raw =
      entry.value !== null && entry.value !== undefined
        ? entry.value
        : point[key as keyof typeof point];
    if (!isPlottableValue(raw)) continue;
    rows.push({
      color: entry.color,
      name: String(entry.name || entry.dataKey || ""),
      value: raw,
    });
  }

  // Single-lift fallback when Recharts omits entry.value but payload.value exists
  if (rows.length === 0 && isPlottableValue(point.value)) {
    rows.push({
      color: payload[0]?.color,
      name: String(payload[0]?.name || "e1RM"),
      value: point.value,
    });
  }

  if (rows.length === 0) return null;

  const suffix = valueSuffix ? ` ${valueSuffix}` : "";

  return (
    <div className="rounded-xl border border-app-border bg-app-surface-elevated px-3 py-2.5 shadow-2xl">
      <p className="text-xs font-semibold text-app-text">
        {point.shortBlockLabel} · {point.weekLabel}
      </p>
      {point.date ? (
        <p className="mt-0.5 text-[11px] text-app-muted">{point.date}</p>
      ) : null}
      <div className="mt-2 space-y-1.5">
        {rows.map((entry) => (
          <div key={entry.name} className="flex items-center gap-2 text-xs">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.color || "var(--app-accent)" }}
            />
            <span className="text-app-muted">{entry.name}</span>
            <span className="ml-auto font-medium text-app-text">
              {entry.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
