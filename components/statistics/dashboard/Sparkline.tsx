"use client";

/**
 * Lightweight SVG sparkline for KPI cards.
 * Handles sparse null weeks (shared e1RM axis), flat series, and single points —
 * Recharts often draws nothing in those cases inside a tiny ResponsiveContainer.
 */
export function Sparkline({
  data,
  color,
  variant = "line",
  className,
  fillContainer = false,
}: {
  data: Array<number | null>;
  color: string;
  variant?: "line" | "bar";
  className?: string;
  /** Stretch to parent bounds (full-card background overlay). */
  fillContainer?: boolean;
}) {
  const numeric = data
    .map((value, index) =>
      value !== null && Number.isFinite(value) ? { index, value } : null,
    )
    .filter((point): point is { index: number; value: number } => point !== null);

  if (data.length === 0 || numeric.length === 0) {
    return (
      <div
        className={
          fillContainer
            ? className || "absolute inset-0"
            : className || "h-10 w-full"
        }
        aria-hidden
      />
    );
  }

  const width = 100;
  const height = 100;
  const padY = 12;
  const padX = 1;

  let min = Math.min(...numeric.map((p) => p.value));
  let max = Math.max(...numeric.map((p) => p.value));
  if (min === max) {
    const pad = Math.max(Math.abs(min) * 0.04, 1);
    min -= pad;
    max += pad;
  }

  const range = max - min || 1;
  const xDenom = Math.max(data.length - 1, 1);

  const toX = (index: number) =>
    padX + (index / xDenom) * (width - padX * 2);
  const toY = (value: number) =>
    height - padY - ((value - min) / range) * (height - padY * 2);

  const points = numeric.map((p) => ({
    x: toX(p.index),
    y: toY(p.value),
  }));

  const pathD =
    points.length === 1
      ? // Single datapoint: draw a flat segment so the sparkline is visible.
        `M ${padX} ${points[0]!.y} L ${width - padX} ${points[0]!.y}`
      : points
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
          .join(" ");

  const wrapperClass = fillContainer
    ? className || "absolute inset-0"
    : className || "h-10 w-full";

  if (variant === "bar") {
    const barWidth = Math.max((width - padX * 2) / data.length - 0.4, 0.5);
    return (
      <div className={wrapperClass} aria-hidden>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="h-full w-full"
        >
          {numeric.map((p) => {
            const x = toX(p.index) - barWidth / 2;
            const y = toY(p.value);
            return (
              <rect
                key={p.index}
                x={x}
                y={y}
                width={barWidth}
                height={Math.max(height - padY - y, 1)}
                fill={color}
                opacity={0.55}
                rx={0.4}
              />
            );
          })}
        </svg>
      </div>
    );
  }

  return (
    <div className={wrapperClass} aria-hidden>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth={fillContainer ? 1.75 : 2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          opacity={fillContainer ? 0.55 : 1}
        />
        {points.length === 1 ? (
          <circle
            cx={points[0]!.x}
            cy={points[0]!.y}
            r={fillContainer ? 2.2 : 2.8}
            fill={color}
            opacity={fillContainer ? 0.75 : 1}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    </div>
  );
}
