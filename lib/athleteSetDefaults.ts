type ExerciseLike = {
  name: string;
  reps: string | null;
  rpe: string | null;
  load?: string | null;
};

type SetRowLike = {
  reps?: string | null;
  rpe?: string | null;
  weight?: string | null;
};

export type AthleteSetField = "reps" | "weight" | "rpe";

export const ATHLETE_SET_FIELDS: AthleteSetField[] = ["reps", "weight", "rpe"];

export function athleteSetFieldKey(setNumber: number, field: AthleteSetField) {
  return `${setNumber}:${field}`;
}

/**
 * Explicit athlete-touched fields reconstructed from saved rows.
 *
 * Walk sets ascending per field. The first non-empty value (and any later value
 * that diverges from the current cascade source) is treated as athlete-touched.
 * Later sets that still match that source stay ghost until the athlete edits them.
 * This covers cascade from set 1 and mid-cascade (e.g. edit set 2 → sets 3+).
 */
export function collectTouchedAthleteSetFieldKeys(
  savedRows: Array<SetRowLike & { set_number: number }>,
): Set<string> {
  const keys = new Set<string>();
  const sorted = [...savedRows].sort((a, b) => a.set_number - b.set_number);

  for (const field of ATHLETE_SET_FIELDS) {
    let lastSourceValue: string | null = null;

    for (const row of sorted) {
      const value = row[field]?.trim() || "";
      if (!value) continue;

      if (lastSourceValue === null || value !== lastSourceValue) {
        keys.add(athleteSetFieldKey(row.set_number, field));
        lastSourceValue = value;
      }
    }
  }

  return keys;
}

/** Later set cell with a value that the athlete has not explicitly edited. */
export function isCascadedGhostField(
  setNumber: number,
  field: AthleteSetField,
  value: string | null | undefined,
  touchedKeys: ReadonlySet<string>,
) {
  if (setNumber <= 1) return false;
  if (!value?.trim()) return false;
  return !touchedKeys.has(athleteSetFieldKey(setNumber, field));
}

/**
 * Fill later (higher set_number) cells from the edited set when those cells
 * were not explicitly athlete-touched. Non-empty cascaded cells become ghosts.
 * Empty cascades clear those cells (and are returned in cascadedKeys for persist).
 */
export function cascadeAthleteSetField<
  T extends SetRowLike & { set_number: number },
>(
  rows: T[],
  sourceSetNumber: number,
  field: AthleteSetField,
  value: string,
  touchedKeys: ReadonlySet<string>,
): {
  rows: T[];
  ghostKeys: Set<string>;
  cascadedKeys: Set<string>;
  sourceKey: string;
} {
  const sourceKey = athleteSetFieldKey(sourceSetNumber, field);
  const nextRows = rows.map((row) =>
    row.set_number === sourceSetNumber
      ? {
          ...row,
          [field]: value,
        }
      : { ...row },
  );

  const ghostKeys = new Set<string>();
  const cascadedKeys = new Set<string>();

  for (const row of nextRows) {
    if (row.set_number <= sourceSetNumber) continue;

    const key = athleteSetFieldKey(row.set_number, field);
    if (touchedKeys.has(key)) continue;

    (row as SetRowLike)[field] = value;
    cascadedKeys.add(key);
    if (value.trim()) {
      ghostKeys.add(key);
    }
  }

  return { rows: nextRows, ghostKeys, cascadedKeys, sourceKey };
}

export function isSbdExercise(name: string) {
  const clean = name.toLowerCase();
  return (
    clean.includes("squat") ||
    clean.includes("bench") ||
    clean.includes("deadlift")
  );
}

export function getCoachRepsDefault(exercise: ExerciseLike) {
  if (!isSbdExercise(exercise.name)) return "";
  return exercise.reps?.trim() || "";
}

export function getCoachRpeDefault(exercise: ExerciseLike) {
  if (isSbdExercise(exercise.name)) return "";

  const programmedRpe = exercise.rpe?.trim();
  if (!programmedRpe) return "";

  const numeric = programmedRpe.replace(/[^\d.,]/g, "").replace(",", ".");
  return numeric || programmedRpe;
}

export function getCoachWeightDefault(exercise: Pick<ExerciseLike, "load">) {
  const load = exercise.load?.trim() || "";
  if (!load || load.includes("%")) return "";
  return load.replace(/kg/gi, "").trim();
}

/**
 * Effective set weight for display / tonnage / intensity / e1RM.
 * Athlete-entered weight always wins when present; otherwise coach prescription kg
 * (or % load text when that is all the coach programmed).
 */
export function resolveEffectiveSetWeight(
  exercise: Pick<ExerciseLike, "load">,
  athleteWeight?: string | null,
): string {
  const athlete = athleteWeight?.trim();
  if (athlete) {
    return athlete.replace(/kg/gi, "").trim() || athlete;
  }

  const coachKg = getCoachWeightDefault(exercise);
  if (coachKg) return coachKg;

  const load = exercise.load?.trim() || "";
  if (!load) return "";
  if (load.includes("%")) return load;
  return load.replace(/kg/gi, "").trim() || load;
}

/**
 * Card / summary level: prefer logged athlete weight average when present,
 * otherwise show the coach prescribed kg so athletes can see programmed loads.
 * Fill-panel inputs must still stay empty until the athlete logs (see merge).
 */
export function resolveEffectiveExerciseKgDisplay(options: {
  athleteAverageKg: string | null | undefined;
  prescribedKg?: string | null | undefined;
}): string {
  const athlete = options.athleteAverageKg?.trim();
  if (athlete && athlete !== "-") return athlete;

  const prescribed = options.prescribedKg?.trim();
  if (prescribed && prescribed !== "-") return prescribed;

  return "-";
}

/**
 * Fill-score / average helpers only — do NOT use to seed athlete fill inputs.
 * Athlete logging inputs must stay empty until the athlete logs or cascades.
 */
export function applyAthleteSetDefaults<T extends SetRowLike>(
  exercise: ExerciseLike,
  row: T,
): T {
  const weightDefault = getCoachWeightDefault(exercise);

  return {
    ...row,
    reps: row.reps?.trim() ? row.reps : getCoachRepsDefault(exercise),
    rpe: row.rpe?.trim() ? row.rpe : getCoachRpeDefault(exercise),
    weight: row.weight?.trim() ? row.weight : weightDefault,
  };
}

/**
 * Build set rows for the athlete fill panel.
 * Never seeds coach kg into editable inputs — prescribed load belongs in placeholders only.
 */
export function mergeAthleteSetRowsWithDefaults<
  T extends SetRowLike & { set_number: number },
>(exercise: ExerciseLike, savedRows: T[], setCount: number): T[] {
  return Array.from({ length: setCount }, (_, index) => {
    const setNumber = index + 1;
    const saved = savedRows.find((row) => row.set_number === setNumber);

    if (!saved) {
      return {
        set_number: setNumber,
        reps: "",
        rpe: "",
        weight: "",
      } as T;
    }

    return {
      ...saved,
      weight: saved.weight?.trim() ? saved.weight : "",
    };
  });
}

/**
 * After cascading a field, return every lower row written by the cascade
 * (filled or cleared) so callers persist them like explicit athlete entries.
 */
export function getCascadedRowsToPersist<
  T extends SetRowLike & { set_number: number },
>(
  rows: T[],
  sourceSetNumber: number,
  field: AthleteSetField,
  cascadedKeys: ReadonlySet<string>,
): T[] {
  return rows.filter((row) => {
    if (row.set_number <= sourceSetNumber) return false;
    return cascadedKeys.has(athleteSetFieldKey(row.set_number, field));
  });
}
