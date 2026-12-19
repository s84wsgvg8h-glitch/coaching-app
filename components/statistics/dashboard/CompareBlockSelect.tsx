"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { BlockMeta } from "@/lib/statisticsChartFilters";
import { resolveCompareBlockTitle } from "@/lib/statisticsBlockCompare";

type CompareBlockSelectProps = {
  blockMetas: BlockMeta[];
  value: string;
  onChange: (blockId: string) => void;
  className?: string;
};

const TRIGGER_CLASS =
  "app-focus-ring inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-full border border-app-border bg-app-surface px-3.5 text-sm font-medium text-app-text transition hover:bg-app-surface-hover sm:w-auto sm:min-w-[9.5rem] sm:max-w-[16rem]";

const MENU_ITEM_CLASS =
  "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition hover:bg-app-surface-hover";

export default function CompareBlockSelect({
  blockMetas,
  value,
  onChange,
  className = "",
}: CompareBlockSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const label = value
    ? resolveCompareBlockTitle(blockMetas, value)
    : "Vergelijk block…";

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

  function pick(blockId: string) {
    onChange(blockId);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Vergelijk block"
        onClick={() => setOpen((current) => !current)}
        className={TRIGGER_CLASS}
      >
        <span className={`truncate ${value ? "" : "text-app-muted"}`}>
          {label}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-app-muted transition ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="listbox"
          aria-label="Vergelijk block kiezen"
          className="absolute right-0 z-30 mt-2 max-h-[min(70vh,28rem)] w-[min(100vw-2rem,18rem)] overflow-y-auto rounded-xl border border-app-border bg-app-surface-elevated p-1 shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
        >
          <button
            type="button"
            role="option"
            aria-selected={!value}
            className={`${MENU_ITEM_CLASS} ${!value ? "text-app-accent" : "text-app-text"}`}
            onClick={() => pick("")}
          >
            <span>Geen vergelijking</span>
            {!value ? (
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
          </button>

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
                const active = value === block.blockId;
                return (
                  <button
                    key={block.blockId}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`${MENU_ITEM_CLASS} ${active ? "text-app-accent" : "text-app-text"}`}
                    onClick={() => pick(block.blockId)}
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
        </div>
      ) : null}
    </div>
  );
}