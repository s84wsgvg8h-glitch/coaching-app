"use client";

import type { ReactNode } from "react";

type TrackingChartCardProps = {
  title: string;
  subtitle?: string;
  value: string;
  children: ReactNode;
  heightClass?: string;
  footer?: ReactNode;
  controls?: ReactNode;
};

/**
 * Tracking-style metric card: title + subtitle left, large value right, chart below.
 */
export default function TrackingChartCard({
  title,
  subtitle,
  value,
  children,
  heightClass = "h-[220px]",
  footer,
  controls,
}: TrackingChartCardProps) {
  return (
    <div className="min-w-0 rounded-2xl border border-app-border bg-app-surface p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[15px] font-semibold tracking-tight text-app-text">
              {title}
            </h3>
            {controls}
          </div>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-app-muted">{subtitle}</p>
          ) : null}
        </div>
        <p className="shrink-0 text-[22px] font-semibold tabular-nums tracking-tight text-app-text">
          {value}
        </p>
      </div>
      <div className={`min-w-0 ${heightClass}`}>{children}</div>
      {footer}
    </div>
  );
}
