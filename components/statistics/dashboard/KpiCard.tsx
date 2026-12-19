"use client";

import { Sparkline } from "@/components/statistics/dashboard/Sparkline";

type KpiCardProps = {
  label: string;
  value: string;
  change: string;
  changeTone?: "up" | "down" | "neutral" | "risk";
  sparkline: Array<number | null>;
  sparkColor: string;
  sparkVariant?: "line" | "bar";
  onClick?: () => void;
};

export default function KpiCard({
  label,
  value,
  change,
  changeTone = "neutral",
  sparkline,
  sparkColor,
  sparkVariant = "line",
  onClick,
}: KpiCardProps) {
  const toneClass =
    changeTone === "up"
      ? "text-emerald-400"
      : changeTone === "down" || changeTone === "risk"
        ? "text-orange-400"
        : "text-app-muted";

  const className = `relative min-h-[112px] w-full overflow-hidden rounded-2xl border border-app-border bg-app-surface p-5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_12px_40px_rgba(0,0,0,0.22)] ${
    onClick
      ? "app-focus-ring cursor-pointer transition hover:border-app-border-strong hover:bg-app-surface-hover"
      : ""
  }`;

  const content = (
    <>
      {/* Full-card background sparkline — all-time series behind copy */}
      <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
        <div className="absolute inset-x-0 bottom-0 top-6 opacity-90">
          <Sparkline
            data={sparkline}
            color={sparkColor}
            variant={sparkVariant}
            fillContainer
            className="absolute inset-0"
          />
        </div>
        {/* Soft scrim so label / value stay readable over the line */}
        <div className="absolute inset-0 bg-gradient-to-b from-app-surface/85 via-app-surface/55 to-app-surface/25" />
      </div>

      <div className="relative z-10">
        <p className="text-[11px] font-medium uppercase tracking-wide text-app-subtle drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]">
          {label}
        </p>
        <p className="mt-3 text-[30px] font-semibold leading-none tracking-tight text-app-text drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">
          {value}
        </p>
        <p
          className={`mt-2 text-xs font-medium drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] ${toneClass}`}
        >
          {change}
        </p>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={className}
        onClick={onClick}
        aria-label={`${label} grafiek openen`}
      >
        {content}
      </button>
    );
  }

  return <div className={className}>{content}</div>;
}
