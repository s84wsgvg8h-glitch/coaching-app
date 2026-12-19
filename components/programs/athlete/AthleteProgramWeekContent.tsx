"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import ProgramDayCoachNoteField from "@/components/programs/ProgramDayCoachNoteField";
import { AthleteProgramDayHeader } from "@/components/programs/athlete/AthleteProgramSidebar";
import AthleteAddExtraExerciseModal from "@/components/programs/athlete/AthleteAddExtraExerciseModal";
import AthleteDayCheckinCard from "@/components/programs/athlete/AthleteDayCheckinCard";
import AthleteExerciseCard, {
  getAthletePriorityBadgeClass,
} from "@/components/programs/athlete/AthleteExerciseCard";
import {
  isAthleteExtraExercise,
  type AthleteExtraExerciseInput,
} from "@/lib/athleteExtraExercise";
import { isAthleteChoiceExercise } from "@/lib/athleteExerciseVariation";
import { resolveEffectiveExerciseKgDisplay } from "@/lib/athleteSetDefaults";
import { getPrescribedKgFromExercise } from "@/lib/exercisePrescription";
import { resolveExerciseLibraryVideoUrl } from "@/lib/exerciseLibraryVideos";
import type { ExerciseLibraryItem } from "@/lib/exerciseLibrary";
import { sortExercisesForDay } from "@/lib/programWeek/sortExercises";
import type {
  AthleteDayCheckin,
  AthleteExerciseSet,
  ProgramDay,
  ProgramExercise,
} from "@/lib/programWeek/types";
import { scrollAthleteDayIntoCenter } from "@/lib/programWeek/scrollDayIntoCenter";
import { formatProgramDayTitle } from "@/lib/programWeek/weekdayFromTitle";

function closestAthleteDayId(grid: HTMLElement): string | null {
  const gridRect = grid.getBoundingClientRect();
  if (gridRect.width < 1) return null;

  const gridCenter = gridRect.left + gridRect.width / 2;
  const slides = grid.querySelectorAll<HTMLElement>(
    ":scope > .athlete-program-day-slide",
  );

  let closestId: string | null = null;
  let closestDistance = Number.POSITIVE_INFINITY;

  slides.forEach((slide) => {
    const rect = slide.getBoundingClientRect();
    if (rect.width < 1) return;
    const id = slide.id.startsWith("program-day-")
      ? slide.id.slice("program-day-".length)
      : "";
    if (!id) return;
    const distance = Math.abs(rect.left + rect.width / 2 - gridCenter);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestId = id;
    }
  });

  return closestId;
}

type AthleteProgramWeekContentProps = {
  mobileWeekNav: ReactNode;
  blockTitle: string;
  weekTitle: string;
  days: ProgramDay[];
  exercisesByDay: Record<string, ProgramExercise[]>;
  userId: string;
  athleteCoachId: string;
  openAthleteDayNotesId: string;
  selectedAthleteExerciseId: string;
  athleteExercisePanelOpen: boolean;
  getAthleteDayCheckin: (dayId: string) => AthleteDayCheckin;
  getDayDate: (day: ProgramDay) => string;
  isDayPast: (date: Date | null) => boolean;
  getDayDateObject: (day: ProgramDay | number) => Date | null;
  updateAthleteDayCheckinLocal: (
    dayId: string,
    updates: Partial<AthleteDayCheckin>,
  ) => void;
  saveAthleteDayCheckin: (
    dayId: string,
    updates: Partial<AthleteDayCheckin>,
  ) => void;
  setOpenAthleteDayNotesId: React.Dispatch<React.SetStateAction<string>>;
  getSetRowsForExercise: (exercise: ProgramExercise) => AthleteExerciseSet[];
  hasIncompleteSetField: (
    rows: AthleteExerciseSet[],
    field: "weight" | "reps" | "rpe",
  ) => boolean;
  getExerciseLibraryItem: (
    exercise: ProgramExercise,
  ) => ExerciseLibraryItem | null;
  getAthleteSetAverage: (
    exercise: ProgramExercise,
    field: "reps" | "weight" | "rpe",
  ) => string;
  getDisplayIntensity: (exercise: ProgramExercise) => string;
  getExercisePriority: (exercise: ProgramExercise) => string;
  getExercisePriorityLabel: (exercise: ProgramExercise) => string;
  capitalizeExerciseName: (name: string) => string;
  openAthleteExercisePanel: (exerciseId: string) => void;
  setPreviewLibraryItem: (item: ExerciseLibraryItem) => void;
  onAddExtraExercise?: (
    dayId: string,
    payload: Pick<AthleteExtraExerciseInput, "name" | "sets" | "reps" | "rpe">,
  ) => Promise<void>;
  onDeleteExtraExercise?: (exerciseId: string) => Promise<void>;
  addingExtraExercise?: boolean;
  deletingExtraExerciseId?: string;
  readOnly?: boolean;
};

export default function AthleteProgramWeekContent({
  mobileWeekNav,
  blockTitle: _blockTitle,
  weekTitle: _weekTitle,
  days,
  exercisesByDay,
  userId,
  athleteCoachId,
  openAthleteDayNotesId,
  selectedAthleteExerciseId,
  athleteExercisePanelOpen,
  getAthleteDayCheckin,
  getDayDate,
  isDayPast,
  getDayDateObject,
  updateAthleteDayCheckinLocal,
  saveAthleteDayCheckin,
  setOpenAthleteDayNotesId,
  getSetRowsForExercise,
  hasIncompleteSetField,
  getExerciseLibraryItem,
  getAthleteSetAverage,
  getDisplayIntensity,
  getExercisePriority,
  getExercisePriorityLabel,
  capitalizeExerciseName,
  openAthleteExercisePanel,
  setPreviewLibraryItem,
  onAddExtraExercise,
  onDeleteExtraExercise,
  addingExtraExercise = false,
  deletingExtraExerciseId = "",
  readOnly = false,
}: AthleteProgramWeekContentProps) {
  const [extraExerciseDayId, setExtraExerciseDayId] = useState<string | null>(
    null,
  );

  const extraExerciseDay = useMemo(
    () => days.find((day) => day.id === extraExerciseDayId) ?? null,
    [days, extraExerciseDayId],
  );

  const canAddExtraExercise =
    !readOnly && Boolean(userId) && Boolean(onAddExtraExercise);

  const daysGridRef = useRef<HTMLDivElement>(null);
  const [activeDayId, setActiveDayId] = useState("");

  useLayoutEffect(() => {
    const grid = daysGridRef.current;
    if (!grid) return;

    const syncActiveDay = () => {
      const nextId = closestAthleteDayId(grid);
      if (!nextId) return;
      setActiveDayId((current) => (current === nextId ? current : nextId));
    };

    syncActiveDay();

    let frame = 0;
    const onScroll = () => {
      syncActiveDay();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncActiveDay);
    };

    grid.addEventListener("scroll", onScroll, { passive: true });

    const slides = grid.querySelectorAll<HTMLElement>(
      ":scope > .athlete-program-day-slide",
    );
    const intersectionObserver = new IntersectionObserver(() => onScroll(), {
      root: grid,
      threshold: [0.55, 0.8],
    });
    slides.forEach((slide) => intersectionObserver.observe(slide));

    const resizeObserver = new ResizeObserver(() => onScroll());
    resizeObserver.observe(grid);

    return () => {
      cancelAnimationFrame(frame);
      grid.removeEventListener("scroll", onScroll);
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
    };
  }, [days]);

  const scrollToDay = (dayId: string) => {
    const grid = daysGridRef.current;
    const dayElement = document.getElementById(`program-day-${dayId}`);
    if (!grid || !(dayElement instanceof HTMLElement)) return;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    setActiveDayId(dayId);
    scrollAthleteDayIntoCenter(
      dayElement,
      grid,
      reduceMotion ? "auto" : "smooth",
    );
  };

  return (
    <div className="athlete-program-main min-w-0 max-w-full overflow-x-hidden">
      {mobileWeekNav}

      <AthleteAddExtraExerciseModal
        open={Boolean(extraExerciseDayId)}
        dayTitle={formatProgramDayTitle(extraExerciseDay?.title) || "deze dag"}
        saving={addingExtraExercise}
        onClose={() => setExtraExerciseDayId(null)}
        onSubmit={async (payload) => {
          if (!extraExerciseDayId || !onAddExtraExercise) return;
          await onAddExtraExercise(extraExerciseDayId, payload);
          setExtraExerciseDayId(null);
        }}
      />

      {days.length > 0 ? (
        <div
          className="athlete-program-day-dots"
          role="group"
          aria-label="Dagen"
        >
          {days.map((day) => {
            const dayLabel = [formatProgramDayTitle(day.title), getDayDate(day)]
              .filter(Boolean)
              .join(", ");
            const isActive = day.id === activeDayId;

            return (
              <button
                key={day.id}
                type="button"
                className={`athlete-program-day-dot-btn${isActive ? " is-active" : ""}`}
                aria-label={dayLabel ? `Ga naar ${dayLabel}` : "Ga naar dag"}
                aria-current={isActive ? "true" : undefined}
                onClick={() => scrollToDay(day.id)}
              >
                <span className="athlete-program-day-dot" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="athlete-program-days-grid" ref={daysGridRef}>
        {days.map((day) => {
          const exercises = sortExercisesForDay(exercisesByDay[day.id] || []);
          const checkin = getAthleteDayCheckin(day.id);
          const dayIsPast = isDayPast(getDayDateObject(day));

          return (
            <div
              key={day.id}
              id={`program-day-${day.id}`}
              className="athlete-program-day-slide"
            >
              <div className="athlete-program-day-column">
              <AthleteProgramDayHeader
                title={day.title}
                dateLabel={getDayDate(day)}
                hasNote={Boolean(checkin.notes?.trim())}
                notesOpen={openAthleteDayNotesId === day.id}
                onToggleNotes={() =>
                  setOpenAthleteDayNotesId((current) =>
                    current === day.id ? "" : day.id,
                  )
                }
              />

              <AthleteDayCheckinCard
                checkin={checkin}
                dayIsPast={dayIsPast}
                notesOpen={openAthleteDayNotesId === day.id}
                readOnly={readOnly}
                onBwChange={(value) =>
                  updateAthleteDayCheckinLocal(day.id, { bw: value })
                }
                onBwBlur={(value) =>
                  saveAthleteDayCheckin(day.id, { bw: value })
                }
                onRecoverySelect={(value) =>
                  saveAthleteDayCheckin(day.id, { recovery: value })
                }
                onFatigueSelect={(value) =>
                  saveAthleteDayCheckin(day.id, { fatigue: value })
                }
                onNotesChange={(value) =>
                  updateAthleteDayCheckinLocal(day.id, { notes: value })
                }
                onNotesBlur={(value) =>
                  saveAthleteDayCheckin(day.id, { notes: value })
                }
              />

              {userId && athleteCoachId ? (
                <ProgramDayCoachNoteField
                  programDayId={day.id}
                  athleteId={userId}
                  coachId={athleteCoachId}
                  canEdit={false}
                  variant="program-dark"
                />
              ) : null}

              {(day.warmup?.trim() || day.notes?.trim()) && (
                <div className="athlete-program-coach-notes">
                  {day.warmup?.trim() ? (
                    <div className="athlete-program-coach-note athlete-program-coach-note--warmup">
                      <p className="athlete-program-coach-note-label">Warmup</p>
                      <p className="whitespace-pre-wrap text-[13px] text-app-text">
                        {day.warmup}
                      </p>
                    </div>
                  ) : null}
                  {day.notes?.trim() ? (
                    <div className="athlete-program-coach-note athlete-program-coach-note--coach">
                      <p className="athlete-program-coach-note-label">
                        Coach notes
                      </p>
                      <p className="whitespace-pre-wrap text-[13px] text-app-text">
                        {day.notes}
                      </p>
                    </div>
                  ) : null}
                </div>
              )}

              <div className="athlete-program-exercise-list">
                {exercises.length === 0 ? (
                  <p className="rounded-xl border border-app-border bg-app-surface p-4 text-[13px] text-app-muted">
                    Geen oefeningen voor deze dag.
                  </p>
                ) : (
                  exercises.map((exercise) => {
                    const setRows = getSetRowsForExercise(exercise);
                    const weightOverdue =
                      dayIsPast && hasIncompleteSetField(setRows, "weight");
                    const linkedLibraryItem = getExerciseLibraryItem(exercise);
                    const hasLibraryVideo = Boolean(
                      resolveExerciseLibraryVideoUrl(linkedLibraryItem),
                    );
                    const prescribedKg = getPrescribedKgFromExercise(exercise);
                    const loggedKg = getAthleteSetAverage(exercise, "weight");
                    const kgValue = resolveEffectiveExerciseKgDisplay({
                      athleteAverageKg: loggedKg,
                      prescribedKg,
                    });
                    const parsedKg = Number.parseFloat(
                      kgValue.replace(",", "."),
                    );
                    const priority = getExercisePriority(exercise);
                    const isExtra = isAthleteExtraExercise(exercise);
                    const isAthleteChoice = isAthleteChoiceExercise(exercise);

                    return (
                      <div key={exercise.id} id={`exercise-${exercise.id}`}>
                        <AthleteExerciseCard
                          name={
                            capitalizeExerciseName(exercise.name) || "Oefening"
                          }
                          priorityLabel={
                            isExtra ? "" : getExercisePriorityLabel(exercise)
                          }
                          priorityClass={getAthletePriorityBadgeClass(priority)}
                          hasLibraryVideo={hasLibraryVideo}
                          isExtra={isExtra}
                          isAthleteChoice={isAthleteChoice}
                          athleteChoiceExercise={exercise}
                          sets={exercise.sets || "—"}
                          reps={exercise.reps || "—"}
                          rpe={getDisplayIntensity(exercise)}
                          kg={kgValue}
                          irpe={getAthleteSetAverage(exercise, "rpe")}
                          kgHighlight={
                            kgValue !== "-" &&
                            (weightOverdue ||
                              (Number.isFinite(parsedKg) && parsedKg >= 100))
                          }
                          isSelected={
                            selectedAthleteExerciseId === exercise.id &&
                            athleteExercisePanelOpen
                          }
                          onOpen={() => openAthleteExercisePanel(exercise.id)}
                          onPreviewVideo={
                            hasLibraryVideo && linkedLibraryItem
                              ? () => setPreviewLibraryItem(linkedLibraryItem)
                              : undefined
                          }
                          onDelete={
                            isExtra && onDeleteExtraExercise && !readOnly
                              ? () => onDeleteExtraExercise(exercise.id)
                              : undefined
                          }
                          deleting={deletingExtraExerciseId === exercise.id}
                        />
                      </div>
                    );
                  })
                )}
              </div>

              {canAddExtraExercise ? (
                <button
                  type="button"
                  onClick={() => setExtraExerciseDayId(day.id)}
                  className="athlete-program-add-exercise"
                  aria-label="Oefening toevoegen"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
