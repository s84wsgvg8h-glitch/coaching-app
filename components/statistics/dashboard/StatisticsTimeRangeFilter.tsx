"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  TRACKING_TIME_SCOPE_OPTIONS,
  parseStatisticsTimeScopeValue,
  statisticsTimeScopeSelectValue,
  withDefaultCustomBlockRange,
  type BlockMeta,
  type StatisticsPeriodFilter,
} from "@/lib/statisticsChartFilters";
import { formatOverviewPeriodLabel } from "@/lib/statisticsOverview";

type StatisticsTimeRangeFilterProps = {
  period: StatisticsPeriodFilter;
  onChange: (period: StatisticsPeriodFilter) => void;
  blockMetas: BlockMeta[];
  /** Compact pill trigger matching Alle/Squat/Bench/Deadlift row. */
  className?: string;
};

const TRIGGER_CLASS =
  "app-focus-ring inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-full border border-app-border bg-app-surface px-3.5 text-sm font-medium text-app-text transition hover:bg-app-surface-hover sm:w-auto sm:min-w-[9.5rem] sm:max-w-[16rem]";

const MENU_ITEM_CLASS =
  "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition hover:bg-app-surface-hover";

export default function StatisticsTimeRangeFilter({
  period,
  onChange,
  blockMetas,
  className = "",
}: StatisticsTimeRangeFilterProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const selectValue = statisticsTimeScopeSelectValue(period);
  const label = formatOverviewPeriodLabel(period, blockMetas);
  const showCustomPickers =
    period.preset === "custom" &&
    (!period.fromBlockId ||
      !period.toBlockId ||
      period.fromBlockId !== period.toBlockId ||
      selectValue === "custom");

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function selectValueAndClose(value: string) {
    const next = withDefaultCustomBlockRange(
      parseStatisticsTimeScopeValue(value),
      blockMetas,
    );
    onChange(next);
    if (value !== "custom") setOpen(false);
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Tijdsperiode"
        onClick={() => setOpen((current) => !current)}
        className={TRIGGER_CLASS}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-app-muted transition ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="listbox"
          aria-label="Tijdsperiode kiezen"
          className="absolute right-0 z-30 mt-2 max-h-[min(70vh,28rem)] w-[min(100vw-2rem,18rem)] overflow-y-auto rounded-xl border border-app-border bg-app-surface-elevated p-1 shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
        >
          {TRACKING_TIME_SCOPE_OPTIONS.map((option) => {
            const active = selectValue === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`${MENU_ITEM_CLASS} ${active ? "text-app-accent" : "text-app-text"}`}
                onClick={() => selectValueAndClose(option.value)}
              >
                <span>{option.label}</span>
                {active ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
              </button>
            );
          })}

          {blockMetas.length > 0 ? (
            <>
              <div
                className="my-1 border-t border-app-border"
                role="separator"
                aria-hidden="true"
              />
              <p className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-app-subtle">
                Blocks
              </p>
              {blockMetas.map((block) => {
                const value = `block:${block.blockId}`;
                const active = selectValue === value;
                return (
                  <button
                    key={block.blockId}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`${MENU_ITEM_CLASS} ${active ? "text-app-accent" : "text-app-text"}`}
                    onClick={() => selectValueAndClose(value)}
                  >
                    <span className="truncate">{block.blockTitle}</span>
                    {active ? (
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </>
          ) : null}

          <div
            className="my-1 border-t border-app-border"
            role="separator"
            aria-hidden="true"
          />
          <button
            type="button"
            role="option"
            aria-selected={selectValue === "custom"}
            className={`${MENU_ITEM_CLASS} ${
              selectValue === "custom" ? "text-app-accent" : "text-app-text"
            }`}
            onClick={() => selectValueAndClose("custom")}
          >
            <span>Custom</span>
            {selectValue === "custom" ? (
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
          </button>

          {showCustomPickers && blockMetas.length > 0 ? (
            <div className="mt-1 space-y-2 border-t border-app-border px-2 py-2">
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-app-subtle">
                  Van block
                </span>
                <select
                  value={period.fromBlockId || blockMetas[0]?.blockId || ""}
                  onChange={(event) =>
                    onChange({
                      preset: "custom",
                      fromBlockId: event.target.value,
                      toBlockId:
                        period.toBlockId ||
                        blockMetas[blockMetas.length - 1]?.blockId,
                    })
                  }
                  className="app-focus-ring min-h-11 w-full rounded-xl border border-app-border bg-app-surface px-3 text-base text-app-text outline-none md:text-sm"
                >
                  {blockMetas.map((block) => (
                    <option key={block.blockId} value={block.blockId}>
                      {block.blockTitle}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-app-subtle">
                  Tot block
                </span>
                <select
                  value={
                    period.toBlockId ||
                    blockMetas[blockMetas.length - 1]?.blockId ||
                    ""
                  }
                  onChange={(event) =>
                    onChange({
                      preset: "custom",
                      fromBlockId: period.fromBlockId || blockMetas[0]?.blockId,
                      toBlockId: event.target.value,
                    })
                  }
                  className="app-focus-ring min-h-11 w-full rounded-xl border border-app-border bg-app-surface px-3 text-base text-app-text outline-none md:text-sm"
                >
                  {blockMetas.map((block) => (
                    <option key={block.blockId} value={block.blockId}>
                      {block.blockTitle}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="app-focus-ring flex min-h-11 w-full items-center justify-center rounded-xl bg-app-text px-3 text-sm font-semibold text-app-bg"
                onClick={() => setOpen(false)}
              >
                Toepassen
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
