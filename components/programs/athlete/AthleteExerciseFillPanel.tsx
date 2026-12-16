"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { normalizeExerciseFormat } from "@/lib/exerciseFormat";
import {
  getAthleteVariationBaseName,
  hasAthleteChosenVariation,
  isAthleteChoiceExercise,
} from "@/lib/athleteExerciseVariation";
import AthleteChoiceVariationBadge from "@/components/programs/week/AthleteChoiceVariationBadge";
import {
  ATHLETE_PLACEHOLDER_INPUT_CLASS,
  isEmptySetField,
  withOverdueInputClass,
} from "@/lib/programDayValidation";
import type {
  AthleteExerciseSet,
  AthleteExerciseVideo,
  PreviousWeekSetData,
  ProgramDay,
  ProgramExercise,
} from "@/lib/programWeek/types";
import {
  getAthleteSetInputDisplayValue,
  shouldSkipAthleteGhostBlurSave,
} from "@/lib/athleteFillPanelGhost";
import { getCoachWeightDefault } from "@/lib/athleteSetDefaults";
import { formatProgramDayTitle } from "@/lib/programWeek/weekdayFromTitle";

type AthleteExerciseFillPanelProps = {
  day: ProgramDay;
  exercise: ProgramExercise;
  setRows: AthleteExerciseSet[];
  dayIsPast: boolean;
  dayDateLabel: string;
  exerciseTitle: string;
  prescribedLabel: string;
  loadingSets: boolean;
  notePanelOpen: boolean;
  exerciseNote: string;
  previousWeekOpen: boolean;
  loadingPreviousWeek: boolean;
  previousWeekMessage: string;
  previousWeekData: PreviousWeekSetData | null;
  uploadingVideoSetKey: string;
  videoRecorderActive?: boolean;
  onClose: () => void;
  onToggleNotePanel: () => void;
  onExerciseNoteChange: (value: string) => void;
  onExerciseNoteBlur: (value: string) => void;
  onTogglePreviousWeek: () => void;
  onOpenVideoRecorder: (setNumber: number) => void;
  onUpdateSet: (
    setNumber: number,
    field: "reps" | "weight" | "rpe",
    value: string,
  ) => void;
  onSaveSet: (
    setNumber: number,
    field: "reps" | "weight" | "rpe",
    value: string,
  ) => void | Promise<void>;
  isGhostField?: (
    setNumber: number,
    field: "reps" | "weight" | "rpe",
  ) => boolean;
  onSetKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onDeleteSetVideo: (setNumber: number) => void;
  getSetVideo: (setNumber: number) => AthleteExerciseVideo | undefined;
  getSetVideoKey: (setNumber: number) => string;
  getE1rmLabel: (row: AthleteExerciseSet) => string | null;
  getAverageFromRows: (
    rows: AthleteExerciseSet[],
    field: "reps" | "weight" | "rpe",
  ) => string;
  readOnly?: boolean;
  canRenameExercise?: boolean;
  renamingExercise?: boolean;
  onRenameExercise?: (name: string) => Promise<void>;
  canChooseVariation?: boolean;
  choosingVariation?: boolean;
  onChooseVariation?: (variationName: string) => Promise<void>;
};

function athleteSetInputKey(
  setNumber: number,
  field: "reps" | "weight" | "rpe",
) {
  return `${setNumber}:${field}`;
}

function placeNumericInputCaretAtEnd(input: HTMLInputElement) {
  const place = () => {
    const len = input.value.length;
    try {
      input.setSelectionRange(len, len);
    } catch {
      // Some input types do not support selection.
    }
  };
  place();
  requestAnimationFrame(place);
}

function scrollFillPanelFieldIntoView(
  target: HTMLElement,
  scrollContainer: HTMLElement,
) {
  const run = () => {
    const viewport = window.visualViewport;
    const padding = 16;
    const targetRect = target.getBoundingClientRect();

    if (viewport) {
      const visibleTop = viewport.offsetTop + padding;
      const visibleBottom = viewport.offsetTop + viewport.height - padding;

      if (targetRect.bottom > visibleBottom) {
        scrollContainer.scrollTop += targetRect.bottom - visibleBottom;
      } else if (targetRect.top < visibleTop) {
        scrollContainer.scrollTop -= visibleTop - targetRect.top;
      }
      return;
    }

    const containerRect = scrollContainer.getBoundingClientRect();
    if (targetRect.bottom > containerRect.bottom - padding) {
      scrollContainer.scrollTop +=
        targetRect.bottom - containerRect.bottom + padding;
    } else if (targetRect.top < containerRect.top + padding) {
      scrollContainer.scrollTop -= containerRect.top + padding - targetRect.top;
    }
  };

  requestAnimationFrame(() => {
    requestAnimationFrame(run);
  });
}

export default function AthleteExerciseFillPanel({
  day,
  exercise,
  setRows,
  dayIsPast,
  dayDateLabel,
  exerciseTitle,
  prescribedLabel,
  loadingSets,
  notePanelOpen,
  exerciseNote,
  previousWeekOpen,
  loadingPreviousWeek,
  previousWeekMessage,
  previousWeekData,
  uploadingVideoSetKey,
  videoRecorderActive = false,
  onClose,
  onToggleNotePanel,
  onExerciseNoteChange,
  onExerciseNoteBlur,
  onTogglePreviousWeek,
  onOpenVideoRecorder,
  onUpdateSet,
  onSaveSet,
  isGhostField,
  onSetKeyDown,
  onDeleteSetVideo,
  getSetVideo,
  getSetVideoKey,
  getE1rmLabel,
  getAverageFromRows,
  readOnly = false,
  canRenameExercise = false,
  renamingExercise = false,
  onRenameExercise,
  canChooseVariation = false,
  choosingVariation = false,
  onChooseVariation,
}: AthleteExerciseFillPanelProps) {
  const coachWeightPlaceholder = getCoachWeightDefault(exercise);
  const panelRef = useRef<HTMLElement>(null);
  const dismissHandleRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previousWeekRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const variationInputRef = useRef<HTMLInputElement>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(exerciseTitle);
  const variationBaseName = getAthleteVariationBaseName(exercise);
  const [variationDraft, setVariationDraft] = useState(
    hasAthleteChosenVariation(exercise) ? exercise.name?.trim() || "" : "",
  );
  const [ghostDisplayCleared, setGhostDisplayCleared] = useState<Set<string>>(
    () => new Set(),
  );
  const bodyScrollTopRef = useRef(0);
  const suppressFieldScrollSyncRef = useRef(0);

  useEffect(() => {
    setTitleDraft(exerciseTitle);
    setEditingTitle(false);
  }, [exercise.id, exerciseTitle]);

  useEffect(() => {
    setVariationDraft(
      hasAthleteChosenVariation(exercise) ? exercise.name?.trim() || "" : "",
    );
  }, [exercise.id, exercise.name, exercise.exercise_format, exercise.variation_base_name]);

  useEffect(() => {
    if (!editingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [editingTitle]);

  const commitRename = useCallback(async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(exerciseTitle);
      setEditingTitle(false);
      return;
    }

    if (trimmed === exerciseTitle || !onRenameExercise) {
      setEditingTitle(false);
      setTitleDraft(exerciseTitle);
      return;
    }

    try {
      await onRenameExercise(trimmed);
      setEditingTitle(false);
    } catch {
      setTitleDraft(exerciseTitle);
      setEditingTitle(false);
    }
  }, [exerciseTitle, onRenameExercise, titleDraft]);

  const cancelRename = useCallback(() => {
    setTitleDraft(exerciseTitle);
    setEditingTitle(false);
  }, [exerciseTitle]);

  const commitVariation = useCallback(async () => {
    const trimmed = variationDraft.trim();
    if (!trimmed || !onChooseVariation) return;

    if (
      hasAthleteChosenVariation(exercise) &&
      trimmed === exercise.name?.trim()
    ) {
      return;
    }

    try {
      await onChooseVariation(trimmed);
    } catch {
      setVariationDraft(
        hasAthleteChosenVariation(exercise) ? exercise.name?.trim() || "" : "",
      );
    }
  }, [exercise, onChooseVariation, variationDraft]);

  const scrollPanelFieldIntoView = useCallback((target: HTMLElement) => {
    const body = bodyRef.current;
    if (body) {
      scrollFillPanelFieldIntoView(target, body);
    }
  }, []);

  const handleFieldFocus = useCallback(
    (
      target: HTMLInputElement,
      setNumber: number,
      field: "reps" | "weight" | "rpe",
      isGhost: boolean,
    ) => {
      if (isGhost) {
        setGhostDisplayCleared((current) => {
          const key = athleteSetInputKey(setNumber, field);
          if (current.has(key)) return current;
          const next = new Set(current);
          next.add(key);
          return next;
        });
        scrollPanelFieldIntoView(target);
        return;
      }

      scrollPanelFieldIntoView(target);
      if (target.dataset.athleteSetInput === "true") {
        placeNumericInputCaretAtEnd(target);
      }
    },
    [scrollPanelFieldIntoView],
  );

  const handleSetFieldBlur = useCallback(
    (
      event: React.FocusEvent<HTMLInputElement>,
      setNumber: number,
      field: "reps" | "weight" | "rpe",
      isGhost: boolean,
    ) => {
      const key = athleteSetInputKey(setNumber, field);
      const value = event.target.value;
      const hadClearedGhostDisplay = ghostDisplayCleared.has(key);

      if (hadClearedGhostDisplay) {
        setGhostDisplayCleared((current) => {
          if (!current.has(key)) return current;
          const next = new Set(current);
          next.delete(key);
          return next;
        });
        if (
          shouldSkipAthleteGhostBlurSave({
            hadClearedGhostDisplay,
            value,
            isGhost,
          })
        ) {
          return;
        }
      }

      void onSaveSet(setNumber, field, value);
    },
    [ghostDisplayCleared, onSaveSet],
  );

  const flushFocusedSetAndClose = useCallback(async () => {
    const active = document.activeElement as HTMLInputElement | null;
    const panel = panelRef.current;

    if (
      active &&
      panel?.contains(active) &&
      active.dataset.athleteSetInput === "true" &&
      active.dataset.setNumber &&
      active.dataset.athleteField
    ) {
      const setNumber = Number(active.dataset.setNumber);
      const field = active.dataset.athleteField as "reps" | "weight" | "rpe";
      const key = athleteSetInputKey(setNumber, field);
      const isGhost = Boolean(isGhostField?.(setNumber, field));
      const hadClearedGhostDisplay = ghostDisplayCleared.has(key);

      if (
        !shouldSkipAthleteGhostBlurSave({
          hadClearedGhostDisplay,
          value: active.value,
          isGhost,
        })
      ) {
        await onSaveSet(setNumber, field, active.value);
      }
    }

    onClose();
  }, [ghostDisplayCleared, isGhostField, onClose, onSaveSet]);

  const getSetFieldDisplayValue = useCallback(
    (
      setNumber: number,
      field: "reps" | "weight" | "rpe",
      rawValue: string | null | undefined,
      isGhost: boolean,
    ) => {
      const key = athleteSetInputKey(setNumber, field);
      return getAthleteSetInputDisplayValue(
        rawValue,
        isGhost,
        ghostDisplayCleared.has(key),
      );
    },
    [ghostDisplayCleared],
  );

  function handleNumericSetUpdate(
    setNumber: number,
    field: "reps" | "weight" | "rpe",
    raw: string,
  ) {
    const filtered = raw.replace(/[^0-9.,]/g, "");
    const key = athleteSetInputKey(setNumber, field);
    setGhostDisplayCleared((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    onUpdateSet(setNumber, field, filtered);
  }

  useEffect(() => {
    const panel = panelRef.current;
    const handle = dismissHandleRef.current;
    const header = headerRef.current;
    const body = bodyRef.current;
    if (!panel || !handle || !header || !body) return;

    const mobileQuery = window.matchMedia("(max-width: 1023px)");
    if (!mobileQuery.matches) return;

    let startY = 0;
    let dragging = false;

    function resetTransform() {
      panel!.style.transform = "";
      panel!.style.transition = "";
    }

    function canStartDrag(target: EventTarget | null) {
      if (!handle || !header) return false;
      if (!target || !(target instanceof Element)) return false;
      if (
        target.closest(
          "input, textarea, button, a, video, .athlete-set-video-btn, .athlete-exercise-panel-rename",
        )
      ) {
        return false;
      }
      return handle.contains(target) || header.contains(target);
    }

    function onTouchStart(event: TouchEvent) {
      if (!canStartDrag(event.target)) return;
      startY = event.touches[0]?.clientY ?? 0;
      dragging = true;
      panel!.style.transition = "none";
    }

    function onTouchMove(event: TouchEvent) {
      if (!dragging) return;
      if (body!.scrollTop > 2) {
        dragging = false;
        resetTransform();
        return;
      }

      const currentY = event.touches[0]?.clientY ?? startY;
      const deltaY = currentY - startY;
      if (deltaY <= 0) return;

      event.preventDefault();
      panel!.style.transform = `translateY(${Math.min(deltaY, 160)}px)`;
    }

    function onTouchEnd(event: TouchEvent) {
      if (!dragging) return;
      dragging = false;
      const endY = event.changedTouches[0]?.clientY ?? startY;
      const deltaY = endY - startY;

      panel!.style.transition = "transform 0.22s ease";
      if (deltaY > 72 && body!.scrollTop <= 2) {
        panel!.style.transform = "translateY(100%)";
        window.setTimeout(() => {
          void flushFocusedSetAndClose();
        }, 180);
        return;
      }

      resetTransform();
    }

    panel.addEventListener("touchstart", onTouchStart, { passive: true });
    panel.addEventListener("touchmove", onTouchMove, { passive: false });
    panel.addEventListener("touchend", onTouchEnd, { passive: true });
    panel.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      panel.removeEventListener("touchstart", onTouchStart);
      panel.removeEventListener("touchmove", onTouchMove);
      panel.removeEventListener("touchend", onTouchEnd);
      panel.removeEventListener("touchcancel", onTouchEnd);
      resetTransform();
    };
  }, [flushFocusedSetAndClose]);

  useEffect(() => {
    if (!previousWeekOpen || loadingPreviousWeek) return;
    previousWeekRef.current?.scrollIntoView({ block: "nearest" });
  }, [previousWeekOpen, loadingPreviousWeek, previousWeekData, previousWeekMessage]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const mobileQuery = window.matchMedia("(max-width: 1023px)");
    if (!mobileQuery.matches) return;

    function syncFocusedField() {
      const scrollContainer = bodyRef.current;
      if (!scrollContainer) return;

      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !scrollContainer.contains(active)) return;
      scrollFillPanelFieldIntoView(active, scrollContainer);
    }

    function onFocusIn(event: FocusEvent) {
      const scrollContainer = bodyRef.current;
      if (!scrollContainer) return;

      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea")) return;
      scrollFillPanelFieldIntoView(target, scrollContainer);
    }

    function onResize() {
      if (Date.now() < suppressFieldScrollSyncRef.current) return;
      syncFocusedField();
    }

    body.addEventListener("focusin", onFocusIn);

    const bodyScrollEl = body;
    function trackBodyScroll() {
      bodyScrollTopRef.current = bodyScrollEl.scrollTop;
    }
    trackBodyScroll();
    bodyScrollEl.addEventListener("scroll", trackBodyScroll, { passive: true });

    window.visualViewport?.addEventListener("resize", onResize);

    return () => {
      body.removeEventListener("focusin", onFocusIn);
      bodyScrollEl.removeEventListener("scroll", trackBodyScroll);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    setGhostDisplayCleared(new Set());
  }, [exercise.id]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const active = document.activeElement;
    const isActiveSetInput =
      active instanceof HTMLInputElement &&
      active.dataset.athleteSetInput === "true" &&
      body.contains(active);

    if (!isActiveSetInput) return;

    const lockedTop = bodyScrollTopRef.current;
    suppressFieldScrollSyncRef.current = Date.now() + 300;

    const restoreScroll = () => {
      body.scrollTop = lockedTop;
    };

    restoreScroll();
    requestAnimationFrame(() => {
      restoreScroll();
      requestAnimationFrame(restoreScroll);
    });
  }, [setRows]);

  return (
    <div
      className={`athlete-exercise-panel-root fixed inset-0 z-50 overflow-x-hidden ${
        videoRecorderActive ? "pointer-events-none" : ""
      }`}
    >
      <button
        type="button"
        aria-label="Sluit oefening invullen"
        onClick={() => void flushFocusedSetAndClose()}
        className="athlete-exercise-panel-backdrop cursor-default"
      />

      <section
        ref={panelRef}
        data-athlete-set-panel="true"
        className="athlete-exercise-panel absolute bottom-0 left-0 right-0 flex w-full max-w-full min-w-0 max-lg:animate-[slidepanel_0.22s_ease-out] flex-col overflow-hidden lg:bottom-auto lg:left-1/2 lg:top-1/2 lg:h-auto lg:max-h-[82vh] lg:w-[min(640px,calc(100vw-32px))] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:animate-[floatpanel_0.18s_ease-out]"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          ref={dismissHandleRef}
          className="athlete-exercise-panel-dismiss-handle shrink-0 touch-none lg:hidden"
          aria-hidden="true"
        >
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-app-surface-hover" />
        </div>

        <div
          ref={headerRef}
          className="athlete-exercise-panel-header flex shrink-0 items-start justify-between gap-3 md:gap-4 touch-none lg:touch-auto"
        >
          <div className="min-w-0 flex-1 pr-2">
            <p className="mb-1.5 text-xs text-app-muted md:text-sm">
              {formatProgramDayTitle(day.title)} · {dayDateLabel}
            </p>
            {editingTitle ? (
              <input
                ref={titleInputRef}
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={() => void commitRename()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void commitRename();
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelRename();
                  }
                }}
                disabled={renamingExercise || readOnly}
                maxLength={120}
                className="w-full rounded-xl border border-app-border bg-app-surface-muted px-3 py-2 text-lg font-bold text-app-text outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent/20 md:text-2xl"
                aria-label="Oefeningnaam"
              />
            ) : (
              <h2 className="text-xl font-bold leading-tight text-app-text md:text-2xl">
                {exerciseTitle}
              </h2>
            )}
            <p className="mt-1 text-xs text-app-muted md:text-sm">
              Voorgeschreven: {prescribedLabel}
            </p>
          </div>

          <div className="athlete-exercise-panel-header-actions flex shrink-0 items-center gap-2">
            {canRenameExercise && onRenameExercise && !readOnly && !editingTitle ? (
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                disabled={renamingExercise}
                className="athlete-exercise-panel-rename app-focus-ring"
                aria-label="Naam wijzigen"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void flushFocusedSetAndClose()}
              className="athlete-exercise-panel-close"
              aria-label="Sluiten"
            >
              ✕
            </button>
          </div>
        </div>

        <div
          ref={bodyRef}
          className="athlete-exercise-panel-body min-h-0 min-w-0 max-w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        >
          {readOnly ? (
            <p className="mb-3 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-xs text-app-muted">
              Alleen bekijken — dit is precies wat de atleet ziet en heeft ingevuld.
            </p>
          ) : null}
          {canChooseVariation && isAthleteChoiceExercise(exercise) ? (
            <div className="mb-4 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-3 py-3 md:px-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                  Jouw variatie
                </p>
                <AthleteChoiceVariationBadge exercise={exercise} variant="athlete" />
              </div>
              <p className="mb-3 text-sm text-app-muted">
                Kies welke variatie je doet voor{" "}
                <span className="font-medium text-app-text">
                  {variationBaseName || "deze oefening"}
                </span>
                . Dit geldt voor alle weken in dit block.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  ref={variationInputRef}
                  type="text"
                  value={variationDraft}
                  onChange={(event) => setVariationDraft(event.target.value)}
                  onFocus={(event) => scrollPanelFieldIntoView(event.currentTarget)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void commitVariation();
                    }
                  }}
                  disabled={choosingVariation || readOnly}
                  maxLength={120}
                  placeholder={`Bijv. wide grip ${variationBaseName || "variatie"}`}
                  className="min-h-11 flex-1 rounded-xl border border-app-border bg-app-surface px-3 py-2.5 text-base text-app-text outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-400/20"
                  aria-label="Gekozen variatie"
                />
                <button
                  type="button"
                  onClick={() => void commitVariation()}
                  disabled={
                    choosingVariation ||
                    readOnly ||
                    !variationDraft.trim() ||
                    (hasAthleteChosenVariation(exercise) &&
                      variationDraft.trim() === exercise.name?.trim())
                  }
                  className="app-btn-primary min-h-11 shrink-0 px-4 disabled:opacity-50"
                >
                  {choosingVariation ? "Opslaan…" : "Variatie opslaan"}
                </button>
              </div>
              {hasAthleteChosenVariation(exercise) ? (
                <p className="mt-2 text-xs text-violet-300">
                  Huidige keuze: {exercise.name}
                </p>
              ) : null}
            </div>
          ) : isAthleteChoiceExercise(exercise) ? (
            <div className="mb-4 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-3 py-3 md:px-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <AthleteChoiceVariationBadge exercise={exercise} variant="athlete" />
              </div>
              <p className="text-sm text-app-muted">
                De atleet kiest zelf de variatie voor{" "}
                <span className="font-medium text-app-text">
                  {variationBaseName || "deze oefening"}
                </span>
                .
              </p>
              {hasAthleteChosenVariation(exercise) ? (
                <p className="mt-2 text-xs text-violet-300">
                  Huidige keuze: {exercise.name}
                </p>
              ) : (
                <p className="mt-2 text-xs text-violet-300">
                  Nog geen variatie ingevuld door de atleet.
                </p>
              )}
            </div>
          ) : null}
          <div className="athlete-exercise-panel-action-chips mb-4 pt-2">
            <button
              type="button"
              onClick={onToggleNotePanel}
              className={`athlete-exercise-panel-action-chip athlete-exercise-panel-action-chip--notes ${
                notePanelOpen ? "is-active" : ""
              }`}
            >
              <span className="athlete-exercise-panel-action-chip-label">
                Athlete notes
              </span>
              {!notePanelOpen && exerciseNote.trim() ? (
                <span className="athlete-exercise-panel-action-chip-preview">
                  {exerciseNote}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={onTogglePreviousWeek}
              className={`athlete-exercise-panel-action-chip athlete-exercise-panel-action-chip--previous ${
                previousWeekOpen ? "is-active" : ""
              }`}
            >
              <span className="athlete-exercise-panel-action-chip-label">
                {previousWeekOpen ? "Verberg vorige week" : "Bekijk vorige week"}
              </span>
            </button>
          </div>

          {notePanelOpen ? (
            <textarea
              value={exerciseNote}
              onChange={(event) => onExerciseNoteChange(event.target.value)}
              onBlur={(event) => onExerciseNoteBlur(event.target.value)}
              onFocus={(event) => scrollPanelFieldIntoView(event.currentTarget)}
              placeholder="Schrijf hier je note bij deze oefening..."
              className="athlete-exercise-panel-notes-input mb-4"
              readOnly={readOnly}
            />
          ) : null}

          {previousWeekOpen ? (
            <div
              className="athlete-exercise-panel-previous-week mb-4"
              ref={previousWeekRef}
            >
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-app-muted">
                    Vorige week
                  </p>
                  <h3 className="text-sm font-bold text-app-text">
                    {previousWeekData
                      ? `${previousWeekData.weekTitle} · ${previousWeekData.dayTitle}`
                      : "Resultaat vorige week"}
                  </h3>
                </div>

                {previousWeekData ? (
                  <div className="grid grid-cols-3 gap-1 text-center text-xs">
                    {(["reps", "weight", "rpe"] as const).map((field) => (
                      <div key={field} className="athlete-exercise-panel-stat-chip">
                        <p className="text-[8px] font-bold uppercase text-app-muted">
                          {field === "weight" ? "KG" : field === "rpe" ? "isRPE" : "REPS"}
                        </p>
                        <p className="font-bold text-app-text">
                          {getAverageFromRows(previousWeekData.rows, field)}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {!loadingPreviousWeek && previousWeekData?.athleteNote?.trim() ? (
                <div className="athlete-exercise-panel-previous-note mb-3">
                  <p className="mb-1 text-[9px] font-bold uppercase text-emerald-400">
                    Athlete notes vorige week
                  </p>
                  <p className="whitespace-pre-wrap text-sm text-app-text">
                    {previousWeekData.athleteNote}
                  </p>
                </div>
              ) : null}

              {loadingPreviousWeek ? (
                <p className="text-sm text-app-muted">Vorige week laden...</p>
              ) : null}

              {!loadingPreviousWeek && previousWeekMessage ? (
                <p className="text-sm text-app-muted">{previousWeekMessage}</p>
              ) : null}

              {!loadingPreviousWeek && previousWeekData ? (
                <div className="space-y-2">
                  {previousWeekData.rows.map((row) => (
                    <div key={`previous-${row.program_exercise_id}-${row.set_number}`} className="athlete-exercise-panel-previous-set">
                      <p className="font-bold">Set {row.set_number}</p>
                      <p>
                        Reps: <span className="font-bold">{row.reps || "-"}</span>
                      </p>
                      <p>
                        KG: <span className="font-bold">{row.weight || "-"}</span>
                      </p>
                      <p>
                        isRPE: <span className="font-bold">{row.rpe || "-"}</span>
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {loadingSets && !readOnly ? (
            <div className="athlete-exercise-panel-loading">Sets laden...</div>
          ) : (
            <div className="space-y-2">
              <div className="athlete-set-header-row">
                <p>Video</p>
                <p>Set</p>
                <p>Reps</p>
                <p>Gewicht</p>
                <p>
                  <Link
                    href="/rpe-tabel"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="athlete-exercise-panel-rpe-link"
                    onClick={(event) => event.stopPropagation()}
                  >
                    RPE
                  </Link>
                </p>
              </div>

              {setRows.map((row, rowIndex) => {
                const video = getSetVideo(row.set_number);
                const videoKey = getSetVideoKey(row.set_number);
                const isUploading = uploadingVideoSetKey === videoKey;
                const repsIsGhost = Boolean(isGhostField?.(row.set_number, "reps"));
                const weightIsGhost = Boolean(
                  isGhostField?.(row.set_number, "weight"),
                );
                const rpeIsGhost = Boolean(isGhostField?.(row.set_number, "rpe"));
                // Only the top row shows recessed field hints; later sets stay blank.
                const showPlaceholders = rowIndex === 0;
                const repsPlaceholder = showPlaceholders
                  ? normalizeExerciseFormat(exercise.exercise_format) === "amrap"
                    ? "AMRAP"
                    : "reps"
                  : undefined;

                return (
                  <div key={`${exercise.id}-${row.set_number}`} className="athlete-set-row">
                    <div className="athlete-set-row-grid">
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => onOpenVideoRecorder(row.set_number)}
                          disabled={readOnly || isUploading}
                          className={`athlete-set-video-btn ${
                            video?.video_url ? "has-video" : ""
                          } ${isUploading ? "is-loading" : ""}`}
                          title={video?.video_url ? "Video vervangen" : "Video toevoegen"}
                        >
                          {isUploading ? "…" : video?.video_url ? "▶" : "+"}
                        </button>
                      </div>

                      <div className="athlete-set-row-label text-sm font-bold text-app-text">
                        Set {row.set_number}
                      </div>

                      <input
                        data-athlete-set-input="true"
                        data-athlete-field="reps"
                        data-set-number={row.set_number}
                        value={getSetFieldDisplayValue(
                          row.set_number,
                          "reps",
                          row.reps,
                          repsIsGhost,
                        )}
                        onChange={(event) =>
                          handleNumericSetUpdate(row.set_number, "reps", event.target.value)
                        }
                        onBlur={(event) =>
                          handleSetFieldBlur(event, row.set_number, "reps", repsIsGhost)
                        }
                        onFocus={(event) =>
                          handleFieldFocus(event.currentTarget, row.set_number, "reps", repsIsGhost)
                        }
                        onKeyDown={onSetKeyDown}
                        placeholder={repsPlaceholder}
                        inputMode="numeric"
                        readOnly={readOnly}
                        className={withOverdueInputClass(
                          `athlete-set-input ${ATHLETE_PLACEHOLDER_INPUT_CLASS}${
                            repsIsGhost ? " is-ghost" : ""
                          }`,
                          dayIsPast && isEmptySetField(row.reps),
                        )}
                      />

                      <input
                        data-athlete-set-input="true"
                        data-athlete-field="weight"
                        data-set-number={row.set_number}
                        value={getSetFieldDisplayValue(
                          row.set_number,
                          "weight",
                          row.weight,
                          weightIsGhost,
                        )}
                        onChange={(event) =>
                          handleNumericSetUpdate(row.set_number, "weight", event.target.value)
                        }
                        onBlur={(event) =>
                          handleSetFieldBlur(event, row.set_number, "weight", weightIsGhost)
                        }
                        onFocus={(event) =>
                          handleFieldFocus(
                            event.currentTarget,
                            row.set_number,
                            "weight",
                            weightIsGhost,
                          )
                        }
                        onKeyDown={onSetKeyDown}
                        placeholder={
                          showPlaceholders
                            ? coachWeightPlaceholder || "kg"
                            : undefined
                        }
                        inputMode="decimal"
                        readOnly={readOnly}
                        className={withOverdueInputClass(
                          `athlete-set-input ${ATHLETE_PLACEHOLDER_INPUT_CLASS}${
                            weightIsGhost ? " is-ghost" : ""
                          }`,
                          dayIsPast && isEmptySetField(row.weight),
                        )}
                      />

                      <input
                        data-athlete-set-input="true"
                        data-athlete-field="rpe"
                        data-set-number={row.set_number}
                        value={getSetFieldDisplayValue(
                          row.set_number,
                          "rpe",
                          row.rpe,
                          rpeIsGhost,
                        )}
                        onChange={(event) =>
                          handleNumericSetUpdate(row.set_number, "rpe", event.target.value)
                        }
                        onBlur={(event) =>
                          handleSetFieldBlur(event, row.set_number, "rpe", rpeIsGhost)
                        }
                        onFocus={(event) =>
                          handleFieldFocus(event.currentTarget, row.set_number, "rpe", rpeIsGhost)
                        }
                        onKeyDown={onSetKeyDown}
                        placeholder={showPlaceholders ? "rpe" : undefined}
                        inputMode="decimal"
                        readOnly={readOnly}
                        className={withOverdueInputClass(
                          `athlete-set-input ${ATHLETE_PLACEHOLDER_INPUT_CLASS}${
                            rpeIsGhost ? " is-ghost" : ""
                          }`,
                          dayIsPast && isEmptySetField(row.rpe),
                        )}
                      />
                    </div>

                    {getE1rmLabel(row) ? (
                      <p className="athlete-set-e1rm">{getE1rmLabel(row)}</p>
                    ) : null}

                    {video?.video_url ? (
                      <div className="athlete-set-video-preview">
                        <video
                          src={video.video_url}
                          controls
                          className="w-full max-h-[220px] rounded-xl bg-black"
                        />
                        {video.caption?.trim() ? (
                          <p className="mt-2 whitespace-pre-wrap rounded-xl bg-app-surface-muted px-3 py-2 text-sm text-app-muted">
                            {video.caption}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onDeleteSetVideo(row.set_number)}
                          className="athlete-set-video-delete"
                        >
                          Video verwijderen
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
