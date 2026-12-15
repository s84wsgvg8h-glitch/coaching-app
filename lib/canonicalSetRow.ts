import {
  getCoachRepsDefault,
  getCoachWeightDefault,
  resolveEffectiveSetWeight,
} from "@/lib/athleteSetDefaults";
import {
  estimateE1rmFromSet,
  parseSetNumber,
} from "@/lib/exercisePrescription";

/**
 * Canonical formatted set metrics — single source of truth for:
 * - Statistics charts / KPIs / Extra grafieken (via StatisticsSetRow)
 * - Raw Data derived columns (e1RM, tonnage, intensity %)
 * - Weekly SBD volume aggregation
 *
 * Product contract (active-set metrics):
 * - A set is **active** when any athlete field (weight / reps / RPE) is non-empty
 *   (includes cascade autofill persisted into athlete_exercise_sets).
 * - Active + empty athlete weight → coach prescribed kg counts (athlete didn't override).
 * - Active + empty athlete reps → coach prescribed reps (athlete-first otherwise).
 * - RPE is athlete-only (prescribed RPE never gates e1RM reliability).
 * - Program-only slots (no athlete_exercise_sets row, never started) → no metrics
 *   (coach kg in the program does not count toward e1RM / athlete tonnage charts).
 * - Athlete row exists but all fields empty (cleared) → no metrics.
 *
 * Display hints (Raw Data greys) are separate from logged metrics — see
 * `formatCanonicalSetDisplayHints`.
 */
export type CanonicalSetMetrics = {
  /** True when any athlete-side field is non-empty (started / cascaded / logged). */
  isActive: boolean;
  /** Effective numeric reps (athlete → coach when active). */
  reps: number | null;
  /** Effective numeric weight kg (athlete → coach kg when active). Null when % or missing. */
  weight: number | null;
  /** Athlete-logged RPE only (0–10). Never prescribed. */
  rpe: number | null;
  e1rm: number | null;
  /** weight × reps contribution for this set, or null. */
  tonnage: number | null;
};

export type CanonicalSetDisplayHints = {
  /** Coach/athlete display weight text (may show prescribed when inactive). */
  weightText: string;
  /** Coach/athlete display reps text. */
  repsText: string;
  /** Athlete RPE if present, else prescribed RPE text (display only). */
  rpeText: string;
};

export type CanonicalSetInput = {
  coachLoad?: string | null;
  coachReps?: string | null;
  /** Optional exercise name — used only for SBD coach-reps default helper. */
  exerciseName?: string | null;
  athleteWeight?: string | null;
  athleteReps?: string | null;
  /** Athlete-logged RPE only — do not pass prescribed RPE for metrics. */
  athleteRpe?: string | null;
  /** Optional prescribed RPE for display hints only. */
  coachRpe?: string | null;
  /**
   * True when a row exists in athlete_exercise_sets for this set_number (even if empty).
   * False for program-only / never-logged slots. Omitted = treated as cleared/inactive.
   */
  athleteRowExists?: boolean;
};

function trimText(value: string | null | undefined) {
  return value?.trim() || "";
}

/** True when the athlete has started this set (logged or cascaded/persisted field). */
export function isCanonicalSetActive(input: CanonicalSetInput): boolean {
  return Boolean(
    trimText(input.athleteWeight) ||
      trimText(input.athleteReps) ||
      trimText(input.athleteRpe),
  );
}

function normalizeRpe(value: number | null): number | null {
  if (value === null || value < 0 || value > 10) return null;
  return Math.round(value * 10) / 10;
}

function resolveMetricsWeightText(input: CanonicalSetInput): string {
  const athlete = trimText(input.athleteWeight);
  if (athlete) {
    return athlete.replace(/kg/gi, "").trim() || athlete;
  }

  const coachKg = getCoachWeightDefault({ load: input.coachLoad ?? null });
  if (coachKg) return coachKg;

  const load = trimText(input.coachLoad);
  if (!load) return "";
  if (load.includes("%")) return load;
  return load.replace(/kg/gi, "").trim() || load;
}

/** Coach-prescribed reps text for metrics — prescription field first, then SBD helper. */
function resolveCoachPrescribedRepsText(input: CanonicalSetInput): string {
  const fromPrescription = trimText(input.coachReps);
  if (fromPrescription) return fromPrescription;

  if (!input.exerciseName) return "";

  return getCoachRepsDefault({
    name: input.exerciseName,
    reps: input.coachReps ?? null,
    rpe: null,
    load: input.coachLoad ?? null,
  });
}

/**
 * Effective reps for metrics: athlete value wins; else coach prescription when
 * this set already has resolvable weight (athlete or coach kg).
 */
function resolveMetricsRepsText(
  input: CanonicalSetInput,
  metricsWeight: number | null,
): string {
  const athlete = trimText(input.athleteReps);
  if (athlete) return athlete;

  if (metricsWeight === null || metricsWeight <= 0) return "";

  return resolveCoachPrescribedRepsText(input);
}

/**
 * Parse one logged/prescribed set into the canonical numeric metrics used
 * everywhere charts and tables agree on numbers.
 *
 * Cleared athlete rows (exist but empty) and program-only prescriptions return null metrics.
 */
export function formatCanonicalSetMetrics(
  input: CanonicalSetInput,
): CanonicalSetMetrics {
  const isActive = isCanonicalSetActive(input);

  if (!isActive) {
    return {
      isActive: false,
      reps: null,
      weight: null,
      rpe: null,
      e1rm: null,
      tonnage: null,
    };
  }

  const weightText = resolveMetricsWeightText(input);
  const rpeText = trimText(input.athleteRpe);

  const weight =
    weightText && !weightText.includes("%")
      ? parseSetNumber(weightText)
      : null;
  const repsText = resolveMetricsRepsText(input, weight);
  const reps = parseSetNumber(repsText);
  const rpe = normalizeRpe(rpeText ? parseSetNumber(rpeText) : null);

  const e1rm =
    reps !== null && weight !== null && weight > 0 && reps > 0
      ? estimateE1rmFromSet(weight, reps, rpe)
      : null;

  const tonnage =
    weight !== null && reps !== null && weight > 0 && reps > 0
      ? weight * reps
      : null;

  return { isActive: true, reps, weight, rpe, e1rm, tonnage };
}

/**
 * Display-only hints for Raw Data / fill UI. May show prescribed values even
 * when the set is inactive — never feed these into chart metrics.
 */
export function formatCanonicalSetDisplayHints(
  input: CanonicalSetInput,
): CanonicalSetDisplayHints {
  const weightText =
    resolveEffectiveSetWeight(
      { load: input.coachLoad ?? null },
      input.athleteWeight,
    ) || "";

  const repsText =
    trimText(input.athleteReps) ||
    trimText(input.coachReps) ||
    "";

  const rpeText =
    trimText(input.athleteRpe) || trimText(input.coachRpe) || "";

  return { weightText, repsText, rpeText };
}

/**
 * Intensity % of set weight vs its own e1RM (Raw Data set column).
 * Charts use 1RM-in-effect instead — label Raw as "vs set-e1RM".
 */
export function intensityPctFromCanonical(
  metrics: CanonicalSetMetrics,
): number | null {
  if (
    !metrics.isActive ||
    metrics.weight === null ||
    metrics.e1rm === null ||
    metrics.weight <= 0 ||
    metrics.e1rm <= 0
  ) {
    return null;
  }
  return Math.round((metrics.weight / metrics.e1rm) * 1000) / 10;
}
