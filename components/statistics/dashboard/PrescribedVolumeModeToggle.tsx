"use client";

import type { PrescribedVolumeMode } from "@/lib/statisticsChartData";

const OPTIONS: Array<{ value: PrescribedVolumeMode; label: string }> = [
  { value: "sets", label: "Sets" },
  { value: "reps", label: "Herhalingen" },
];

export default function PrescribedVolumeModeToggle({
  value,
  onChange,
}: {
  value: PrescribedVolumeMode;
  onChange: (mode: PrescribedVolumeMode) => void;
}) {
  return (
    <div
      className="flex w-full min-w-0 rounded-xl bg-app-surface-muted p-1 sm:w-auto"
      role="group"
      aria-label="Voorgeschreven volume weergave"
    >
      {OPTIONS.map((option) => {
        const isActive = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={isActive}
            className={`app-focus-ring min-h-11 flex-1 rounded-lg px-3 text-[12px] font-semibold transition sm:min-h-9 sm:flex-none sm:px-4 sm:text-sm ${
              isActive
                ? "bg-app-text text-app-bg shadow-sm"
                : "text-app-muted hover:text-app-text"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}