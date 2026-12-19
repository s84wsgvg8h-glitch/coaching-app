import type { SbdLift } from "@/lib/chatVolumeData";

/**
 * Lift-variant scope tiers (cumulative). Used internally by classification /
 * matching; product charts always use the full family (quaternary).
 *
 * Mapping from the competition / variant catalog:
 * - primary     → competition lifts only
 * - secondary   → primary + closest variants (paused squat/DL, close-grip, deficit)
 * - tertiary    → through hinge/skill variants (RDL/Romanian, tempo, SSB, front, block pull)
 * - quaternary  → all classified SBD names for the lift (rack pull, 330, incline, …)
 *
 * Filters are inclusive of closer tiers. Narrower filters remain available for
 * tests / advanced callers; UI no longer exposes Primary–Quaternary selection.
 */
export type LiftVariantFilter =
  | "primary"
  | "secondary"
  | "tertiary"
  | "quaternary";

/**
 * Full classified SBD family for a lift (all tiers). Used by e1RM charts,
 * tonnage, KPI sparklines, and GL points — same breadth everywhere.
 */
export const TONNAGE_LIFT_VARIANT_FILTER: LiftVariantFilter = "quaternary";

/** @deprecated Prefer TONNAGE_LIFT_VARIANT_FILTER — e1RM and tonnage share full family. */
export const DEFAULT_LIFT_VARIANT_FILTER: LiftVariantFilter =
  TONNAGE_LIFT_VARIANT_FILTER;

const LIFT_VARIANT_TIER_RANK: Record<LiftVariantFilter, number> = {
  primary: 0,
  secondary: 1,
  tertiary: 2,
  quaternary: 3,
};

export const LIFT_VARIANT_FILTER_OPTIONS: Array<{
  value: LiftVariantFilter;
  label: string;
}> = [
  { value: "primary", label: "Primary only" },
  { value: "secondary", label: "Through secondary" },
  { value: "tertiary", label: "Through tertiary" },
  { value: "quaternary", label: "All variants" },
];

/** True accessories — never enter SBD e1RM series. RDL/Romanian are deadlift tertiary. */
const ACCESSORY_PATTERNS = [
  "row",
  "leg press",
  "split squat",
  "lunge",
  "curl",
  "extension",
  "pulldown",
  "fly",
  "raise",
  "ab ",
  "core",
  "calf",
  "hip thrust",
  "good morning",
  "warm",
  "warmup",
  "warm-up",
  "opwarm",
];

const SQUAT_PRIMARY = [
  "squat",
  "competition squat",
  "comp squat",
  "back squat",
  "low bar squat",
  "high bar squat",
];

const SQUAT_SECONDARY = ["paused squat"];

const SQUAT_TERTIARY = [
  "tempo squat",
  "front squat",
  "safety bar squat",
  "ssb squat",
  "box squat",
];

/** Non-competition squat names — must win over bare "squat" substring matching. */
const SQUAT_VARIANT_ONLY = [
  ...SQUAT_SECONDARY,
  ...SQUAT_TERTIARY,
];

const SQUAT_VARIANTS = [...SQUAT_PRIMARY, ...SQUAT_VARIANT_ONLY];

const BENCH_PRIMARY = [
  "bench",
  "benchpress",
  "bench press",
  "competition bench",
  "comp bench",
  "paused bench",
  "paused benchpress",
];

const BENCH_SECONDARY = ["close grip bench", "close grip benchpress"];

const BENCH_TERTIARY = [
  "spoto bench",
  "spoto benchpress",
  "tempo bench",
  "tempo benchpress",
];

const BENCH_QUATERNARY = [
  "incline bench",
  "330 benchpress",
  "330 bench",
];

const BENCH_VARIANT_ONLY = [
  ...BENCH_SECONDARY,
  ...BENCH_TERTIARY,
  ...BENCH_QUATERNARY,
];

const BENCH_VARIANTS = [...BENCH_PRIMARY, ...BENCH_VARIANT_ONLY];

const DEADLIFT_PRIMARY = [
  "deadlift",
  "competition deadlift",
  "comp deadlift",
  "conventional deadlift",
  "sumo deadlift",
];

const DEADLIFT_SECONDARY = ["paused deadlift", "deficit deadlift"];

const DEADLIFT_TERTIARY = [
  "block pull",
  "rdl",
  "romanian",
  "romanian deadlift",
  "paused rdl",
  "stiff leg deadlift",
  "stiff-leg deadlift",
  "stiff legged deadlift",
];

const DEADLIFT_QUATERNARY = ["rack pull"];

const DEADLIFT_VARIANT_ONLY = [
  ...DEADLIFT_SECONDARY,
  ...DEADLIFT_TERTIARY,
  ...DEADLIFT_QUATERNARY,
];

const DEADLIFT_VARIANTS = [...DEADLIFT_PRIMARY, ...DEADLIFT_VARIANT_ONLY];

function normalizeExerciseName(name: string) {
  return name
    .toLowerCase()
    .replace(/[''`´]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesAny(name: string, patterns: string[]) {
  return patterns.some(
    (pattern) => name === pattern || name.includes(pattern),
  );
}

/**
 * Competition matching must not treat "paused squat" as competition just because
 * the name includes the stem "squat". Variant-only names win; single-token stems
 * ("squat" / "bench" / "deadlift") only match exactly.
 */
function matchesCompetitionName(
  name: string,
  competitionPatterns: string[],
  variantOnlyPatterns: string[],
) {
  if (matchesAny(name, variantOnlyPatterns)) return false;

  return competitionPatterns.some((pattern) => {
    if (name === pattern) return true;
    if (pattern.includes(" ") && name.includes(pattern)) return true;
    return false;
  });
}

function isAccessory(name: string) {
  return ACCESSORY_PATTERNS.some((pattern) => name.includes(pattern));
}

function resolveTier(
  name: string,
  isCompetition: boolean,
  secondary: string[],
  tertiary: string[],
  quaternary: string[] = [],
): LiftVariantFilter {
  if (isCompetition) return "primary";
  if (matchesAny(name, secondary)) return "secondary";
  if (matchesAny(name, tertiary)) return "tertiary";
  if (quaternary.length > 0 && matchesAny(name, quaternary)) return "quaternary";
  return "quaternary";
}

export type LiftClassification = {
  lift: SbdLift;
  /** @deprecated Prefer `tier === "primary"` — kept for existing call sites. */
  isCompetition: boolean;
  isVariant: boolean;
  tier: LiftVariantFilter;
};

export function categorizeLift(exerciseName: string): LiftClassification | null {
  const name = normalizeExerciseName(exerciseName);
  if (!name || isAccessory(name)) return null;

  if (matchesAny(name, SQUAT_VARIANTS) || name.includes("squat") || name.includes("knie")) {
    const isCompetition = matchesCompetitionName(
      name,
      SQUAT_PRIMARY,
      SQUAT_VARIANT_ONLY,
    );
    const tier = resolveTier(
      name,
      isCompetition,
      SQUAT_SECONDARY,
      SQUAT_TERTIARY,
    );
    return {
      lift: "squat",
      isCompetition,
      isVariant: !isCompetition,
      tier,
    };
  }

  if (
    matchesAny(name, BENCH_VARIANTS) ||
    (name.includes("bench") && !name.includes("incline"))
  ) {
    const isCompetition = matchesCompetitionName(
      name,
      BENCH_PRIMARY,
      BENCH_VARIANT_ONLY,
    );
    const tier = resolveTier(
      name,
      isCompetition,
      BENCH_SECONDARY,
      BENCH_TERTIARY,
      BENCH_QUATERNARY,
    );
    return {
      lift: "bench",
      isCompetition,
      isVariant: !isCompetition,
      tier,
    };
  }

  if (
    matchesAny(name, DEADLIFT_VARIANTS) ||
    name.includes("deadlift") ||
    name.includes("rdl") ||
    name.includes("romanian")
  ) {
    const isCompetition = matchesCompetitionName(
      name,
      DEADLIFT_PRIMARY,
      DEADLIFT_VARIANT_ONLY,
    );
    const tier = resolveTier(
      name,
      isCompetition,
      DEADLIFT_SECONDARY,
      DEADLIFT_TERTIARY,
      DEADLIFT_QUATERNARY,
    );
    return {
      lift: "deadlift",
      isCompetition,
      isVariant: !isCompetition,
      tier,
    };
  }

  return null;
}

export function matchesLiftVariantFilter(
  classification: LiftClassification,
  filter: LiftVariantFilter,
) {
  return (
    LIFT_VARIANT_TIER_RANK[classification.tier] <= LIFT_VARIANT_TIER_RANK[filter]
  );
}

export function getLiftVariantFilterLabel(filter: LiftVariantFilter) {
  return (
    LIFT_VARIANT_FILTER_OPTIONS.find((option) => option.value === filter)
      ?.label || filter
  );
}
