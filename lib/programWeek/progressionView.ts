import {
  applyIntensityInput,
  applyLoadKgInput,
  getIntensityInputDisplay,
  getLoadKgInputDisplay,
} from "@/lib/programWeek/intensityInput";
import { daySlotKey } from "@/lib/programWeek/applyExerciseAcrossBlock";
import type {
  AthleteExerciseSet,
  ProgramDay,
  ProgramExercise,
  ProgramWeek,
} from "@/lib/programWeek/types";

export type CoachProgressionRow = {
  key: string;
  name: string;
  baseName: string;
  dayNumber: number;
  exerciseNumber: number;
  prescription: string;
  cells: Record<string, ProgramExercise | null>;
};

export type BlockProgressionSnapshot = {
  weeks: ProgramWeek[];
  daysByWeek: Record<string, ProgramDay[]>;
  exercisesByDay: Record<string, ProgramExercise[]>;
  athleteSetsByExerciseId: Record<string, AthleteExerciseSet[]>;
};

export type ProgressionCellContent = {
  plainText: string;
  loadDiffers: boolean;
  coachLoad: string | null;
  athleteLoad: string | null;
  rest: string;
};

function normalizeProgressionExerciseName(name: string | null | undefined) {
  return (name || "").trim().toLowerCase();
}

export function formatProgressionNumber(value: number) {
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded).replace(".", ",");
}

function parseProgressionNumber(value: string | null | undefined) {
  if (!value || value === "-") return null;
  const cleanValue = value
    .replace(/kg/gi, "")
    .replace("%", "")
    .replace(",", ".")
    .trim();
  const parsedValue = Number(cleanValue);
  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function getDayShortName(dayTitle: string | null | undefined, dayNumber: number) {
  const cleanTitle = (dayTitle || "").trim().toLowerCase();
  if (cleanTitle.includes("maandag")) return "ma";
  if (cleanTitle.includes("dinsdag")) return "di";
  if (cleanTitle.includes("woensdag")) return "wo";
  if (cleanTitle.includes("donderdag")) return "do";
  if (cleanTitle.includes("vrijdag")) return "vr";
  if (cleanTitle.includes("zaterdag")) return "za";
  if (cleanTitle.includes("zondag")) return "zo";
  const byNumber = ["ma", "di", "wo", "do", "vr", "za", "zo"];
  return byNumber[Math.max(0, Math.min(dayNumber - 1, 6))] || `d${dayNumber}`;
}

function getCoachPrescription(exercise: ProgramExercise) {
  const sets = (exercise.sets || "").trim();
  const reps = (exercise.reps || "").trim();
  if (sets && reps) return `${sets}x${reps}`;
  if (sets) return sets;
  if (reps) return reps;
  return "1x-";
}

function getProgressionGroupPriority(name: string) {
  const category = getProgressionExerciseCategory(name);
  if (category === "squat") return 1;
  if (category === "bench") return 2;
  if (category === "deadlift") return 3;
  return 4;
}

export type ProgressionLiftCategory = "squat" | "bench" | "deadlift" | "overig";

export type ProgressionLiftFilter = {
  showSquat: boolean;
  showBench: boolean;
  showDeadlift: boolean;
  showOverig: boolean;
};

export const DEFAULT_PROGRESSION_LIFT_FILTER: ProgressionLiftFilter = {
  showSquat: true,
  showBench: true,
  showDeadlift: true,
  showOverig: true,
};

export function getProgressionExerciseCategory(
  exerciseName: string,
): ProgressionLiftCategory {
  const cleanName = exerciseName.toLowerCase();
  if (cleanName.includes("deadlift")) return "deadlift";
  if (cleanName.includes("benchpress") || cleanName.includes("bench press")) {
    return "bench";
  }
  if (cleanName.includes("bench")) return "bench";
  if (cleanName.includes("squat")) return "squat";
  return "overig";
}

export function filterCoachProgressionRows(
  rows: CoachProgressionRow[],
  filter: ProgressionLiftFilter,
) {
  return rows.filter((row) => {
    const category = getProgressionExerciseCategory(row.baseName);
    if (category === "squat") return filter.showSquat;
    if (category === "bench") return filter.showBench;
    if (category === "deadlift") return filter.showDeadlift;
    return filter.showOverig;
  });
}

export type ProgressionCellDisplay = {
  showLoad: boolean;
  showReps: boolean;
  showRpe: boolean;
};

export const DEFAULT_PROGRESSION_CELL_DISPLAY: ProgressionCellDisplay = {
  showLoad: true,
  showReps: true,
  showRpe: true,
};

function formatLoadKgText(exercise: ProgramExercise): string {
  const loadKg = getLoadKgInputDisplay(exercise);
  if (!loadKg) return "";

  const numeric = parseProgressionNumber(loadKg);
  if (numeric !== null) {
    return `${formatProgressionNumber(numeric)}kg`;
  }

  return loadKg.includes("kg") ? loadKg : `${loadKg}kg`;
}

function formatLoadKgFromNumber(value: number) {
  return `${formatProgressionNumber(value)}kg`;
}

export function averageAthleteLoadKg(
  athleteSets: AthleteExerciseSet[] | undefined,
) {
  if (!athleteSets?.length) return null;

  const weights = athleteSets
    .map((set) => parseProgressionNumber(set.weight))
    .filter((value): value is number => value !== null && value > 0);

  if (weights.length === 0) return null;

  const average =
    weights.reduce((total, value) => total + value, 0) / weights.length;
  return Math.round(average * 10) / 10;
}

function getCoachLoadLabel(exercise: ProgramExercise) {
  return formatLoadKgText(exercise);
}

function buildProgressionLoadComparison(
  exercise: ProgramExercise,
  athleteSets?: AthleteExerciseSet[],
) {
  const coachKg = getCoachLoadLabel(exercise);
  const coachLabel = coachKg || "-";
  const athleteAverage = averageAthleteLoadKg(athleteSets);
  const athleteLabel =
    athleteAverage !== null ? formatLoadKgFromNumber(athleteAverage) : null;

  if (!athleteLabel) {
    return {
      plainText: coachLabel,
      differs: false,
      coachLabel,
      athleteLabel: null as string | null,
    };
  }

  if (!coachKg) {
    return {
      plainText: athleteLabel,
      differs: true,
      coachLabel: "-",
      athleteLabel,
    };
  }

  const coachNumeric = parseProgressionNumber(getLoadKgInputDisplay(exercise));
  if (coachNumeric !== null && Math.abs(coachNumeric - athleteAverage!) < 0.05) {
    return {
      plainText: coachLabel,
      differs: false,
      coachLabel,
      athleteLabel: null,
    };
  }

  return {
    plainText: `${coachLabel} · ${athleteLabel}`,
    differs: true,
    coachLabel,
    athleteLabel,
  };
}

function buildProgressionCellRest(
  exercise: ProgramExercise,
  display: ProgressionCellDisplay,
) {
  const { showLoad, showReps, showRpe } = display;
  const repsPart = (exercise.reps || "").trim();
  const intensityPart = formatIntensityText(exercise);

  if (showLoad && showReps && showRpe) {
    return ` x ${repsPart || "-"} ${intensityPart || "-"}`.trimEnd();
  }
  if (!showLoad && showReps && !showRpe) {
    return repsPart || "-";
  }
  if (!showLoad && !showReps && showRpe) {
    return intensityPart || "-";
  }
  if (showLoad && showReps && !showRpe) {
    return ` x ${repsPart || "-"}`;
  }
  if (showLoad && !showReps && showRpe) {
    return intensityPart ? ` ${intensityPart}` : "";
  }
  if (!showLoad && showReps && showRpe) {
    return `${repsPart || "-"} ${intensityPart || "-"}`.trim();
  }

  return "";
}

function formatIntensityText(exercise: ProgramExercise): string {
  const intensity = getIntensityInputDisplay(exercise);
  if (!intensity) return "";
  if (intensity.includes("%")) return intensity;
  return `rpe ${intensity}`;
}

function rawLoadForEdit(exercise: ProgramExercise): string {
  const loadKg = getLoadKgInputDisplay(exercise);
  if (loadKg) return loadKg.replace(/kg/gi, "").trim();
  return "";
}

function rawIntensityForEdit(exercise: ProgramExercise): string {
  const intensity = getIntensityInputDisplay(exercise);
  if (!intensity) return "";
  if (intensity.includes("%")) {
    return intensity.replace(/%/g, "").trim();
  }
  return intensity;
}

function formatCoachProgressionCellPlainText(
  exercise: ProgramExercise | null | undefined,
  display: ProgressionCellDisplay = DEFAULT_PROGRESSION_CELL_DISPLAY,
) {
  if (!exercise) return "";

  const { showLoad, showReps, showRpe } = display;
  if (!showLoad && !showReps && !showRpe) return "";

  const loadPart = formatLoadKgText(exercise);
  const repsPart = (exercise.reps || "").trim();
  const intensityPart = formatIntensityText(exercise);

  if (showLoad && showReps && showRpe) {
    return `${loadPart || "-"} x ${repsPart || "-"} ${intensityPart || "-"}`;
  }
  if (showLoad && !showReps && !showRpe) {
    return loadPart || "-";
  }
  if (!showLoad && showReps && !showRpe) {
    return repsPart || "-";
  }
  if (!showLoad && !showReps && showRpe) {
    return intensityPart || "-";
  }
  if (showLoad && showReps && !showRpe) {
    return `${loadPart || "-"} x ${repsPart || "-"}`;
  }
  if (showLoad && !showReps && showRpe) {
    return `${loadPart || "-"} ${intensityPart || "-"}`.trim();
  }
  if (!showLoad && showReps && showRpe) {
    return `${repsPart || "-"} ${intensityPart || "-"}`.trim();
  }

  return "";
}

export function formatCoachProgressionCellContent(
  exercise: ProgramExercise | null | undefined,
  display: ProgressionCellDisplay = DEFAULT_PROGRESSION_CELL_DISPLAY,
  athleteSets?: AthleteExerciseSet[],
): ProgressionCellContent {
  if (!exercise) {
    return {
      plainText: "",
      loadDiffers: false,
      coachLoad: null,
      athleteLoad: null,
      rest: "",
    };
  }

  const { showLoad, showReps, showRpe } = display;
  if (!showLoad && !showReps && !showRpe) {
    return {
      plainText: "",
      loadDiffers: false,
      coachLoad: null,
      athleteLoad: null,
      rest: "",
    };
  }

  if (!showLoad) {
    const plainText = formatCoachProgressionCellPlainText(exercise, display);
    return {
      plainText,
      loadDiffers: false,
      coachLoad: null,
      athleteLoad: null,
      rest: plainText,
    };
  }

  const loadComparison = buildProgressionLoadComparison(exercise, athleteSets);
  const rest = buildProgressionCellRest(exercise, display);
  const plainText = `${loadComparison.plainText}${rest}`.trim();

  return {
    plainText,
    loadDiffers: loadComparison.differs,
    coachLoad: loadComparison.coachLabel,
    athleteLoad: loadComparison.athleteLabel,
    rest,
  };
}

export function formatCoachProgressionCellText(
  exercise: ProgramExercise | null | undefined,
  display: ProgressionCellDisplay = DEFAULT_PROGRESSION_CELL_DISPLAY,
  athleteSets?: AthleteExerciseSet[],
) {
  return formatCoachProgressionCellContent(exercise, display, athleteSets)
    .plainText;
}

export function formatCoachProgressionCellTextForEdit(
  exercise: ProgramExercise | null | undefined,
  display: ProgressionCellDisplay = DEFAULT_PROGRESSION_CELL_DISPLAY,
) {
  if (!exercise) return "";

  const { showLoad, showReps, showRpe } = display;
  const loadRaw = rawLoadForEdit(exercise);
  const repsRaw = (exercise.reps || "").trim();
  const intensityRaw = rawIntensityForEdit(exercise);

  if (showLoad && showReps && showRpe) {
    const parts: string[] = [];
    if (loadRaw && repsRaw) {
      parts.push(`${loadRaw} x ${repsRaw}`);
    } else if (loadRaw) {
      parts.push(loadRaw);
    } else if (repsRaw) {
      parts.push(repsRaw);
    }
    if (intensityRaw) {
      parts.push(intensityRaw);
    }
    return parts.join(" ");
  }

  if (showLoad && showReps && !showRpe) {
    if (loadRaw && repsRaw) return `${loadRaw} x ${repsRaw}`;
    if (loadRaw) return loadRaw;
    return repsRaw;
  }

  if (showLoad && !showReps && showRpe) {
    const parts = [loadRaw, intensityRaw].filter(Boolean);
    return parts.join(" ");
  }

  if (!showLoad && showReps && showRpe) {
    const parts = [repsRaw, intensityRaw].filter(Boolean);
    return parts.join(" ");
  }

  if (showLoad && !showReps && !showRpe) return loadRaw;
  if (!showLoad && showReps && !showRpe) return repsRaw;
  if (!showLoad && !showReps && showRpe) return intensityRaw;

  return "";
}

function strField(value: string | null | undefined) {
  return value?.trim() || "";
}

export function parseCoachProgressionEditText(
  text: string,
  display: ProgressionCellDisplay,
  exercise: ProgramExercise,
): { load: string; reps: string; rpe: string } | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-") {
    return null;
  }

  const { showLoad, showReps, showRpe } = display;
  const result = {
    load: exercise.load?.trim() || "",
    reps: exercise.reps?.trim() || "",
    rpe: exercise.rpe?.trim() || "",
  };

  const activeCount = [showLoad, showReps, showRpe].filter(Boolean).length;

  if (activeCount === 1) {
    if (showLoad) {
      const updates = applyLoadKgInput(exercise, trimmed);
      return {
        ...result,
        load: strField(updates.load),
        rpe: strField(updates.rpe) || result.rpe,
      };
    }
    if (showReps) {
      return { ...result, reps: trimmed };
    }
    const updates = applyIntensityInput(exercise, trimmed);
    return {
      ...result,
      load: strField(updates.load),
      rpe: strField(updates.rpe),
    };
  }

  let loadInput = "";
  let repsInput = "";
  let intensityInput = "";

  function splitRepsIntensity(value: string) {
    const idx = value.lastIndexOf(" ");
    if (idx > 0) {
      repsInput = value.slice(0, idx).trim();
      intensityInput = value.slice(idx + 1).trim();
    } else {
      repsInput = value;
    }
  }

  function splitLoadIntensity(value: string) {
    const idx = value.lastIndexOf(" ");
    if (idx > 0) {
      loadInput = value.slice(0, idx).trim();
      intensityInput = value.slice(idx + 1).trim();
    } else {
      loadInput = value;
    }
  }

  if (showLoad && showReps && showRpe) {
    const xMatch = trimmed.match(/^(.+?)\s+x\s+(.+)$/i);
    if (xMatch) {
      loadInput = xMatch[1].trim();
      splitRepsIntensity(xMatch[2].trim());
    } else {
      splitRepsIntensity(trimmed);
    }
  } else if (showLoad && showReps) {
    const xMatch = trimmed.match(/^(.+?)\s+x\s+(.+)$/i);
    if (xMatch) {
      loadInput = xMatch[1].trim();
      repsInput = xMatch[2].trim();
    } else {
      loadInput = trimmed;
    }
  } else if (showLoad && showRpe) {
    splitLoadIntensity(trimmed);
  } else if (showReps && showRpe) {
    splitRepsIntensity(trimmed);
  }

  let workingExercise: Pick<ProgramExercise, "load" | "rpe"> = {
    load: result.load,
    rpe: result.rpe,
  };

  if (showLoad && loadInput) {
    const updates = applyLoadKgInput(workingExercise, loadInput);
    result.load = strField(updates.load);
    result.rpe = strField(updates.rpe) || result.rpe;
    workingExercise = { load: result.load, rpe: result.rpe };
  }

  if (showReps && repsInput) {
    result.reps = repsInput === "-" ? "" : repsInput;
  }

  if (showRpe && intensityInput) {
    const updates = applyIntensityInput(workingExercise, intensityInput);
    result.load = strField(updates.load);
    result.rpe = strField(updates.rpe);
  }

  return result;
}

export function buildCoachProgressionClearUpdates(
  exercise: ProgramExercise,
  display: ProgressionCellDisplay,
): { load: string; reps: string; rpe: string } {
  const { showLoad, showReps, showRpe } = display;

  return {
    load: showLoad ? "" : exercise.load?.trim() || "",
    reps: showReps ? "" : exercise.reps?.trim() || "",
    rpe: showRpe ? "" : exercise.rpe?.trim() || "",
  };
}

export function buildCoachProgressionRows(
  snapshot: BlockProgressionSnapshot,
): CoachProgressionRow[] {
  const rowMap = new Map<string, CoachProgressionRow>();

  for (const week of snapshot.weeks) {
    const days = snapshot.daysByWeek[week.id] || [];

    for (const day of days) {
      const exercises = [...(snapshot.exercisesByDay[day.id] || [])].sort(
        (a, b) => (a.exercise_number || 0) - (b.exercise_number || 0),
      );
      // Count repeats of the same name+prescription on this weekday/day slot
      // within one week. Do NOT use absolute exercise_number in the row key —
      // that splits the same Saturday lift across weeks when order differs.
      const occurrenceByIdentity = new Map<string, number>();
      const daySlot = daySlotKey(day);

      exercises.forEach((exercise, exerciseIndex) => {
        const baseName = exercise.name || "Oefening";
        const cleanName = normalizeProgressionExerciseName(baseName);
        if (!cleanName) return;

        const dayShort = getDayShortName(day.title, day.day_number);
        const exerciseNumber = exercise.exercise_number || exerciseIndex + 1;
        const prescription = getCoachPrescription(exercise);
        const prescriptionKey = prescription.toLowerCase();
        const identity = exercise.block_slot_key
          ? `slot:${exercise.block_slot_key}`
          : `name:${cleanName}__${prescriptionKey}`;
        const occurrence = occurrenceByIdentity.get(identity) || 0;
        occurrenceByIdentity.set(identity, occurrence + 1);

        /*
          Align across weeks by weekday/day-slot + identity + occurrence.
          Example: first "Paused deadlift 3x3" on Zaterdag in every week
          shares one row, even if it is exercise #3 in week 1 and #5 in week 2.
          A second identical name+prescription on the same day stays separate.
          block_slot_key still groups athlete variation renames.
        */
        const key = [daySlot, identity, String(occurrence)].join("__");

        if (!rowMap.has(key)) {
          rowMap.set(key, {
            key,
            name: `${dayShort.toUpperCase()} ${baseName} ${prescription}`,
            baseName,
            dayNumber: day.day_number,
            exerciseNumber,
            prescription,
            cells: {},
          });
        }

        const item = rowMap.get(key)!;
        item.exerciseNumber = Math.min(item.exerciseNumber, exerciseNumber);
        item.cells[week.id] = exercise;
      });
    }
  }

  return Array.from(rowMap.values()).sort((a, b) => {
    const priorityA = getProgressionGroupPriority(a.baseName);
    const priorityB = getProgressionGroupPriority(b.baseName);
    if (priorityA !== priorityB) return priorityA - priorityB;
    if (priorityA === 4) {
      const nameCompare = a.baseName.localeCompare(b.baseName);
      if (nameCompare !== 0) return nameCompare;
    }
    if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
    if (a.exerciseNumber !== b.exerciseNumber) {
      return a.exerciseNumber - b.exerciseNumber;
    }
    return a.prescription.localeCompare(b.prescription);
  });
}

export function getProgressionExerciseColorClass(exerciseName: string) {
  const category = getProgressionExerciseCategory(exerciseName);
  if (category === "deadlift") return "is-deadlift";
  if (category === "bench") return "is-bench";
  if (category === "squat") return "is-squat";
  return "";
}

export function patchProgressionSnapshotExercise(
  snapshot: BlockProgressionSnapshot,
  exerciseId: string,
  updates: Partial<ProgramExercise>,
): BlockProgressionSnapshot {
  let changed = false;
  const nextExercisesByDay: Record<string, ProgramExercise[]> = {};

  for (const [dayId, exercises] of Object.entries(snapshot.exercisesByDay)) {
    nextExercisesByDay[dayId] = exercises.map((exercise) => {
      if (exercise.id !== exerciseId) return exercise;
      changed = true;
      return { ...exercise, ...updates };
    });
  }

  if (!changed) return snapshot;
  return { ...snapshot, exercisesByDay: nextExercisesByDay };
}

export function patchProgressionSnapshotExercises(
  snapshot: BlockProgressionSnapshot,
  patches: Array<{
    exerciseId: string;
    updates: Partial<ProgramExercise>;
  }>,
): BlockProgressionSnapshot {
  let next = snapshot;
  for (const patch of patches) {
    next = patchProgressionSnapshotExercise(
      next,
      patch.exerciseId,
      patch.updates,
    );
  }
  return next;
}

export function isProgressionCellBlank(text: string | null | undefined) {
  const trimmed = (text || "").trim();
  return !trimmed || trimmed === "-" || trimmed === "—";
}

/**
 * Normalize a seed/edit value for autofill apply.
 * Display strings like "rpe 10" become "10" so intensity parsing works.
 */
export function normalizeProgressionAutofillSeedText(
  text: string | null | undefined,
): string {
  let trimmed = (text || "").trim();
  if (isProgressionCellBlank(trimmed)) return "";
  trimmed = trimmed.replace(/^rpe\s+/i, "").trim();
  if (isProgressionCellBlank(trimmed)) return "";
  return trimmed;
}

/**
 * Single-field-aware cell text for ⌘D. Avoids multi-field edit strings
 * (e.g. "10 10" from reps+rpe) when only Intensity/Load/Reps is shown.
 */
export function getCoachProgressionAutofillCellText(
  exercise: ProgramExercise | null | undefined,
  display: ProgressionCellDisplay = DEFAULT_PROGRESSION_CELL_DISPLAY,
): string {
  if (!exercise) return "";

  const { showLoad, showReps, showRpe } = display;
  const activeCount = [showLoad, showReps, showRpe].filter(Boolean).length;

  if (activeCount === 1) {
    if (showLoad) {
      return normalizeProgressionAutofillSeedText(rawLoadForEdit(exercise));
    }
    if (showReps) {
      return normalizeProgressionAutofillSeedText(
        (exercise.reps || "").trim(),
      );
    }
    return normalizeProgressionAutofillSeedText(rawIntensityForEdit(exercise));
  }

  return normalizeProgressionAutofillSeedText(
    formatCoachProgressionCellTextForEdit(exercise, display),
  );
}

function parseAutofillNumericToken(text: string): {
  value: number;
  usesComma: boolean;
  format: (value: number) => string;
} | null {
  const trimmed = text.trim();
  if (isProgressionCellBlank(trimmed)) return null;

  const match = trimmed.match(/^(.*?)(-?\d+(?:[.,]\d+)?)(.*)$/);
  if (!match) return null;

  const prefix = match[1] ?? "";
  const numRaw = match[2] ?? "";
  const suffix = match[3] ?? "";
  if (!numRaw) return null;

  // Reject when prefix/suffix still contain digits — ambiguous multi-number cells.
  if (/\d/.test(prefix) || /\d/.test(suffix)) return null;

  const value = Number(numRaw.replace(",", "."));
  if (!Number.isFinite(value)) return null;

  const usesComma = numRaw.includes(",");
  return {
    value,
    usesComma,
    format: (nextValue: number) => {
      const absolute = Math.abs(nextValue);
      const rounded = Math.round(absolute * 1000) / 1000;
      let numText: string;
      if (Number.isInteger(rounded)) {
        numText = String(rounded);
      } else if (usesComma) {
        numText = String(rounded).replace(".", ",");
      } else {
        numText = String(rounded);
      }
      if (nextValue < 0) numText = `-${numText}`;
      return `${prefix}${numText}${suffix}`;
    },
  };
}

/**
 * Contiguous filled run immediately left of `startIndex` (exclusive),
 * returned left→right (closest-to-start is last).
 */
export function collectAdjacentFilledRunBefore(
  rowTexts: string[],
  startIndex: number,
): string[] {
  const run: string[] = [];
  for (let index = startIndex - 1; index >= 0; index -= 1) {
    const text = (rowTexts[index] || "").trim();
    if (isProgressionCellBlank(text)) break;
    run.unshift(text);
  }
  return run;
}

/**
 * Contiguous filled run immediately right of `endIndex` (exclusive),
 * returned left→right (closest-to-end is first).
 */
export function collectAdjacentFilledRunAfter(
  rowTexts: string[],
  endIndex: number,
): string[] {
  const run: string[] = [];
  for (let index = endIndex + 1; index < rowTexts.length; index += 1) {
    const text = (rowTexts[index] || "").trim();
    if (isProgressionCellBlank(text)) break;
    run.push(text);
  }
  return run;
}

function autofillFromFilledSelection(editTexts: string[]): string[] | null {
  const filled = editTexts
    .map((text, index) => ({ index, text: text.trim() }))
    .filter((item) => !isProgressionCellBlank(item.text));

  if (filled.length === 0) return null;

  if (filled.length === 1) {
    const value = filled[0].text;
    return editTexts.map(() => value);
  }

  const uniqueValues = new Set(filled.map((item) => item.text));
  if (uniqueValues.size === 1) {
    const value = filled[0].text;
    const next = editTexts.map((text) =>
      isProgressionCellBlank(text) ? value : text,
    );
    return next.some((text, index) => text !== editTexts[index]) ? next : null;
  }

  const points = filled.map((item) => {
    const token = parseAutofillNumericToken(item.text);
    if (!token) return null;
    return {
      index: item.index,
      value: token.value,
      usesComma: token.usesComma,
      format: token.format,
    };
  });

  if (points.some((point) => point === null)) return null;

  const ordered = (
    points as Array<{
      index: number;
      value: number;
      usesComma: boolean;
      format: (value: number) => string;
    }>
  ).sort((a, b) => a.index - b.index);

  if (ordered.length < 2) return null;

  const deltas: number[] = [];
  for (let i = 1; i < ordered.length; i += 1) {
    const indexDelta = ordered[i].index - ordered[i - 1].index;
    if (indexDelta <= 0) return null;
    deltas.push((ordered[i].value - ordered[i - 1].value) / indexDelta);
  }

  const step = deltas[0];
  const epsilon = 1e-6;
  if (!deltas.every((delta) => Math.abs(delta - step) < epsilon)) {
    return null;
  }

  const origin = ordered[0];
  const formatter =
    [...ordered].reverse().find((point) => point.usesComma)?.format ??
    ordered[ordered.length - 1].format;

  const next = editTexts.map((text, index) => {
    if (!isProgressionCellBlank(text)) return text;
    const value = origin.value + (index - origin.index) * step;
    return formatter(value);
  });

  return next.some((text, index) => text !== editTexts[index]) ? next : null;
}

/**
 * Build autofill edit texts for a selection (⌘D / Ctrl+D).
 * - One filled cell in the selection → copy that value to every selected cell.
 * - Multiple numeric cells with a constant per-index step → continue the
 *   pattern into blank cells (e.g. 8, 8.5, -, - → 8, 8.5, 9, 9.5).
 * - Selection all blank → use adjacent leading/trailing filled run as seed
 *   (Excel-like fill from the cell left/right of the selection).
 */
export function buildCoachProgressionAutofillTexts(
  editTexts: string[],
  options?: {
    leadingTexts?: string[];
    trailingTexts?: string[];
  },
): string[] | null {
  if (editTexts.length === 0) return null;

  const normalized = editTexts.map((text) =>
    normalizeProgressionAutofillSeedText(text),
  );
  const leading = (options?.leadingTexts ?? [])
    .map((text) => normalizeProgressionAutofillSeedText(text))
    .filter((text) => !isProgressionCellBlank(text));
  const trailing = (options?.trailingTexts ?? [])
    .map((text) => normalizeProgressionAutofillSeedText(text))
    .filter((text) => !isProgressionCellBlank(text));

  const selectionHasFilled = normalized.some(
    (text) => !isProgressionCellBlank(text),
  );
  if (selectionHasFilled) {
    return autofillFromFilledSelection(normalized);
  }

  if (leading.length > 0) {
    const extended = [...leading, ...normalized];
    const filled = autofillFromFilledSelection(extended);
    if (!filled) return null;
    return filled.slice(leading.length);
  }

  if (trailing.length > 0) {
    const extended = [...normalized, ...trailing];
    const filled = autofillFromFilledSelection(extended);
    if (!filled) return null;
    return filled.slice(0, normalized.length);
  }

  return null;
}

/**
 * Autofill a week-range selection within one row of edit texts.
 * `selectionStart`/`selectionEnd` are inclusive week indices.
 */
export function buildCoachProgressionRowAutofillTexts(
  rowEditTexts: string[],
  selectionStart: number,
  selectionEnd: number,
): string[] | null {
  if (
    selectionStart < 0 ||
    selectionEnd < selectionStart ||
    selectionEnd >= rowEditTexts.length
  ) {
    return null;
  }

  const selected = rowEditTexts.slice(selectionStart, selectionEnd + 1);
  return buildCoachProgressionAutofillTexts(selected, {
    leadingTexts: collectAdjacentFilledRunBefore(rowEditTexts, selectionStart),
    trailingTexts: collectAdjacentFilledRunAfter(rowEditTexts, selectionEnd),
  });
}

export async function fetchBlockProgressionSnapshot(
  weeks: ProgramWeek[],
  fetchDays: (weekIds: string[]) => Promise<ProgramDay[]>,
  fetchExercises: (dayIds: string[]) => Promise<ProgramExercise[]>,
  fetchAthleteSets?: (
    exerciseIds: string[],
  ) => Promise<AthleteExerciseSet[]>,
): Promise<BlockProgressionSnapshot> {
  const sortedWeeks = [...weeks].sort(
    (a, b) => a.week_number - b.week_number,
  );
  const weekIds = sortedWeeks.map((week) => week.id);

  if (weekIds.length === 0) {
    return {
      weeks: [],
      daysByWeek: {},
      exercisesByDay: {},
      athleteSetsByExerciseId: {},
    };
  }

  const days = await fetchDays(weekIds);
  const daysByWeek: Record<string, ProgramDay[]> = {};
  weekIds.forEach((id) => {
    daysByWeek[id] = [];
  });
  days.forEach((day) => {
    if (!daysByWeek[day.program_week_id]) {
      daysByWeek[day.program_week_id] = [];
    }
    daysByWeek[day.program_week_id].push(day);
  });
  Object.values(daysByWeek).forEach((weekDays) => {
    weekDays.sort((a, b) => a.day_number - b.day_number);
  });

  const dayIds = days.map((day) => day.id);
  const exercises =
    dayIds.length > 0 ? await fetchExercises(dayIds) : [];

  const exercisesByDay: Record<string, ProgramExercise[]> = {};
  dayIds.forEach((id) => {
    exercisesByDay[id] = [];
  });
  exercises.forEach((exercise) => {
    if (!exercisesByDay[exercise.program_day_id]) {
      exercisesByDay[exercise.program_day_id] = [];
    }
    exercisesByDay[exercise.program_day_id].push(exercise);
  });

  const athleteSetsByExerciseId: Record<string, AthleteExerciseSet[]> = {};
  const exerciseIds = exercises.map((exercise) => exercise.id);

  if (fetchAthleteSets && exerciseIds.length > 0) {
    const athleteSets = await fetchAthleteSets(exerciseIds);
    athleteSets.forEach((set) => {
      if (!athleteSetsByExerciseId[set.program_exercise_id]) {
        athleteSetsByExerciseId[set.program_exercise_id] = [];
      }
      athleteSetsByExerciseId[set.program_exercise_id].push(set);
    });

    Object.values(athleteSetsByExerciseId).forEach((sets) => {
      sets.sort((a, b) => a.set_number - b.set_number);
    });
  }

  return {
    weeks: sortedWeeks,
    daysByWeek,
    exercisesByDay,
    athleteSetsByExerciseId,
  };
}
