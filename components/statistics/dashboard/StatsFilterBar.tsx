"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
type StatsFilterBarProps = {
  athleteOptions: Array<{ id: string; name: string }>;
  selectedAthleteId: string;
  onAthleteChange: (athleteId: string) => void;
  /** Centered athlete picker only (no label). */
  athleteOnly?: boolean;
};

/** Content-sized topbar select (~14–16rem); custom chevron inset from the right edge. */
const ATHLETE_SELECT_CLASS =
  "app-focus-ring min-h-11 w-auto max-w-[16rem] min-w-[7rem] appearance-none truncate rounded-xl border border-app-border bg-app-surface py-2 pl-3 pr-10 text-base text-app-text outline-none md:text-sm";

function resolveTopbarCenterSlot(): HTMLElement | null {
  const slots = document.querySelectorAll<HTMLElement>("[data-shell-topbar-center]");
  if (slots.length === 0) {
    return document.getElementById("shell-topbar-center");
  }

  // Prefer a visible slot (desktop vs mobile chrome).
  for (const slot of slots) {
    if (slot.getClientRects().length > 0) return slot;
  }

  return slots[0] ?? null;
}

function AthleteTopbarSelect({
  athleteOptions,
  selectedAthleteId,
  onAthleteChange,
}: {
  athleteOptions: Array<{ id: string; name: string }>;
  selectedAthleteId: string;
  onAthleteChange: (athleteId: string) => void;
}) {
  return (
    <div className="relative inline-block max-w-[16rem]">
      <select
        value={selectedAthleteId}
        onChange={(event) => onAthleteChange(event.target.value)}
        aria-label="Atleet"
        className={ATHLETE_SELECT_CLASS}
      >
        {athleteOptions.map((athlete) => (
          <option key={athlete.id} value={athlete.id}>
            {athlete.name}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-app-muted"
        aria-hidden="true"
      />
    </div>
  );
}

export default function StatsFilterBar({
  athleteOptions,
  selectedAthleteId,
  onAthleteChange,
  athleteOnly = false,
}: StatsFilterBarProps) {
  const [topbarCenter, setTopbarCenter] = useState<HTMLElement | null>(null);
  const [slotReady, setSlotReady] = useState(!athleteOnly);

  useLayoutEffect(() => {
    if (!athleteOnly) return;

    const syncSlot = () => {
      setTopbarCenter(resolveTopbarCenterSlot());
      setSlotReady(true);
    };

    syncSlot();

    // Re-resolve after layout/breakpoint changes (mobile ↔ desktop chrome).
    window.addEventListener("resize", syncSlot);
    return () => window.removeEventListener("resize", syncSlot);
  }, [athleteOnly]);

  if (athleteOnly) {
    if (athleteOptions.length === 0 || !slotReady) return null;

    const select = (
      <AthleteTopbarSelect
        athleteOptions={athleteOptions}
        selectedAthleteId={selectedAthleteId}
        onAthleteChange={onAthleteChange}
      />
    );

    if (topbarCenter) {
      return createPortal(select, topbarCenter);
    }

    // Fallback when topbar slot is missing (e.g. non-shell layout).
    return (
      <div className="mb-4 flex w-full justify-center px-1">{select}</div>
    );
  }

  return null;
}
