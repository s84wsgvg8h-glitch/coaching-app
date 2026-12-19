import assert from "node:assert/strict";
import {
  aggregateWeeklySbdVolume,
  classifySbdLift,
  resolveVolumeLift,
  type VolumeLoggedSetInput,
} from "../lib/chatVolumeData";
import {
  aggregateWeeklySbdVolumeFromSetRows,
  buildTonnageChart,
  buildTonnageChartFromSetRows,
  type StatisticsSetRow,
} from "../lib/statisticsChartData";
import {
  buildWeeklyE1rmSeries,
  formatE1rmChartStatusLine,
  isReliableE1rmSet,
} from "../lib/statisticsE1rm";
import {
  DEFAULT_LIFT_VARIANT_FILTER,
  TONNAGE_LIFT_VARIANT_FILTER,
} from "../lib/statisticsLiftCatalog";
import {
  DEFAULT_STATISTICS_OVERVIEW_PREFS,
  loadStatisticsOverviewPrefs,
  saveStatisticsOverviewPrefs,
  statisticsOverviewPrefsKey,
} from "../lib/statisticsChartPreferences";

function baseSet(
  overrides: Partial<VolumeLoggedSetInput> &
    Pick<VolumeLoggedSetInput, "exerciseName" | "athleteWeight" | "athleteReps">,
): VolumeLoggedSetInput {
  return {
    coachLoad: null,
    coachReps: null,
    blockId: "block-4",
    blockTitle: "Block 4",
    blockStartDate: "2025-10-06",
    weekId: "week-1",
    weekTitle: "Week 1",
    weekNumber: 1,
    dayNumber: 2,
    ...overrides,
  };
}

// --- Catalog alignment: RDL counts for tonnage family ---
assert.equal(classifySbdLift("Paused rdl's"), "deadlift");
assert.equal(classifySbdLift("RDL"), "deadlift");
assert.equal(classifySbdLift("Romanian deadlift"), "deadlift");
assert.equal(classifySbdLift("Split squat"), null, "accessories stay out");
assert.equal(TONNAGE_LIFT_VARIANT_FILTER, "quaternary");
assert.equal(
  resolveVolumeLift("Paused rdl's"),
  "deadlift",
  "default tonnage scope includes tertiary RDL",
);
assert.equal(resolveVolumeLift("Rack pull"), "deadlift");
assert.equal(
  resolveVolumeLift("Paused rdl's", "secondary"),
  null,
  "optional narrower filter still works when explicitly passed",
);

// Aron Block 4 W1 case: only Paused rdl's — must produce deadlift tonnage
const aronBlock4W1 = aggregateWeeklySbdVolume([
  baseSet({
    exerciseName: "Paused rdl's",
    athleteWeight: "170",
    athleteReps: "6",
  }),
  baseSet({
    exerciseName: "Paused rdl's",
    athleteWeight: "160",
    athleteReps: "7",
    dayNumber: 2,
  }),
]);

assert.equal(aronBlock4W1.length, 1);
assert.equal(aronBlock4W1[0]!.deadlift.sets, 2);
assert.equal(aronBlock4W1[0]!.deadlift.tonnage, 170 * 6 + 160 * 7);

const tonnageBars = buildTonnageChart(aronBlock4W1, "deadlift", {
  startDate: "",
  endDate: "",
});
assert.equal(tonnageBars.length, 1);
assert.equal(tonnageBars[0]!.value, Math.round(170 * 6 + 160 * 7));

// Weeks with only other-lift volume must not pad deadlift tonnage chart
const mixedWeek = aggregateWeeklySbdVolume([
  baseSet({
    exerciseName: "Squat",
    athleteWeight: "200",
    athleteReps: "5",
    weekId: "week-squat-only",
    weekNumber: 3,
  }),
  baseSet({
    exerciseName: "Paused rdl's",
    athleteWeight: "150",
    athleteReps: "8",
    weekId: "week-rdl",
    weekNumber: 5,
    blockStartDate: "2025-10-06",
  }),
]);
assert.equal(mixedWeek.length, 2);
const deadliftOnlyBars = buildTonnageChart(mixedWeek, "deadlift", {
  startDate: "",
  endDate: "",
});
assert.equal(
  deadliftOnlyBars.length,
  1,
  "squat-only weeks must not appear as empty deadlift bars",
);
assert.equal(deadliftOnlyBars[0]!.value, 150 * 8);

// Effective weight: coach kg when athlete left weight blank
const coachWeightWeek = aggregateWeeklySbdVolume([
  baseSet({
    exerciseName: "Front squat",
    athleteWeight: "",
    athleteReps: "5",
    coachLoad: "100kg",
    coachReps: "5",
    athleteRowExists: true,
  }),
]);
assert.equal(coachWeightWeek[0]!.squat.tonnage, 500);

// Coach reps when athlete filled weight but left reps empty
const coachRepsTonnage = aggregateWeeklySbdVolume([
  baseSet({
    exerciseName: "TTK deadlift",
    coachLoad: "225kg",
    coachReps: "1",
    athleteWeight: "225",
    athleteReps: "",
    athleteRowExists: true,
  }),
]);
assert.equal(coachRepsTonnage[0]!.deadlift.tonnage, 225);

function setRow(
  overrides: Partial<StatisticsSetRow> &
    Pick<StatisticsSetRow, "exerciseName" | "weight" | "reps">,
): StatisticsSetRow {
  const weight = overrides.weight ?? null;
  const reps = overrides.reps ?? null;
  return {
    athleteId: "a1",
    blockId: "block-4",
    blockTitle: "Block 4",
    weekId: "week-1",
    weekTitle: "Week 1",
    weekNumber: 1,
    weekKey: "block-4:week-1",
    weekStartDate: "2025-10-06",
    date: "2025-10-07",
    rpe: 8,
    e1rm: null,
    tonnage:
      weight !== null && reps !== null && weight > 0 && reps > 0
        ? weight * reps
        : null,
    sbdLift: "squat",
    intensityPct: null,
    ...overrides,
  };
}

// Product rule: tonnage and e1RM both include the full lift family by default.
assert.equal(DEFAULT_LIFT_VARIANT_FILTER, TONNAGE_LIFT_VARIANT_FILTER);
assert.equal(formatE1rmChartStatusLine("weekly_best"), "hoogste e1rm per week");
assert.equal(
  formatE1rmChartStatusLine("weekly_average"),
  "gemiddelde e1rm per week",
);

const frontSquatOnlyWeek: StatisticsSetRow[] = [
  setRow({
    exerciseName: "Front squat",
    weight: 120,
    reps: 5,
    rpe: 8,
    sbdLift: "squat",
    e1rm: 120 * (1 + 5 / 30),
  }),
  setRow({
    exerciseName: "Front squat",
    weight: 115,
    reps: 5,
    rpe: 8,
    sbdLift: "squat",
    e1rm: 115 * (1 + 5 / 30),
  }),
];

const squatTonnage = buildTonnageChartFromSetRows(
  frontSquatOnlyWeek,
  "squat",
);
assert.equal(squatTonnage.length, 1);
assert.equal(squatTonnage[0]!.value, 120 * 5 + 115 * 5);

// Canonical set rows → weekly volume must match aggregateWeeklySbdVolume numbers
const fromSetRows = aggregateWeeklySbdVolumeFromSetRows([
  setRow({
    exerciseName: "Paused rdl's",
    weight: 170,
    reps: 6,
    sbdLift: "deadlift",
    weekKey: "block-4:week-1",
  }),
  setRow({
    exerciseName: "Paused rdl's",
    weight: 160,
    reps: 7,
    sbdLift: "deadlift",
    weekKey: "block-4:week-1",
  }),
]);
assert.equal(fromSetRows.length, 1);
assert.equal(fromSetRows[0]!.deadlift.tonnage, aronBlock4W1[0]!.deadlift.tonnage);
assert.equal(fromSetRows[0]!.deadlift.sets, aronBlock4W1[0]!.deadlift.sets);

assert.ok(isReliableE1rmSet(frontSquatOnlyWeek[0]!));
const e1rmPrimary = buildWeeklyE1rmSeries(
  frontSquatOnlyWeek,
  "squat",
  "weekly_best",
  "primary",
);
assert.equal(
  e1rmPrimary.filter((point) => point.value !== null).length,
  0,
  "Explicit primary filter still skips front-squat-only weeks",
);

const e1rmFullFamily = buildWeeklyE1rmSeries(
  frontSquatOnlyWeek,
  "squat",
  "weekly_best",
);
assert.ok(
  e1rmFullFamily.some((point) => point.value !== null),
  "Default e1RM uses full family and plots front squat",
);
assert.equal(
  e1rmFullFamily.find((point) => point.value !== null)?.value,
  Math.max(120 * (1 + 5 / 30), 115 * (1 + 5 / 30)),
  "Hoogste = weekly max across all squat-family days",
);

const e1rmAverage = buildWeeklyE1rmSeries(
  frontSquatOnlyWeek,
  "squat",
  "weekly_average",
);
const averagePoint = e1rmAverage.find((point) => point.value !== null);
assert.ok(averagePoint);
const expectedAverage =
  Math.round(
    ((120 * (1 + 5 / 30) + 115 * (1 + 5 / 30)) / 2) * 10,
  ) / 10;
assert.equal(
  averagePoint!.value,
  expectedAverage,
  "Gemiddelde = weekly mean across all squat-family days",
);

// Explicit product rule: mean of every reliable set e1RM that week (not max,
// not average of daily maxes). 200 + 220 + 240 → gemiddelde 220, hoogste 240.
const mixedWeekSets: StatisticsSetRow[] = [
  setRow({
    exerciseName: "Squat",
    weight: 180,
    reps: 3,
    rpe: 8,
    e1rm: 200,
    date: "2024-01-01",
  }),
  setRow({
    exerciseName: "Squat",
    weight: 200,
    reps: 3,
    rpe: 8,
    e1rm: 220,
    date: "2024-01-02",
  }),
  setRow({
    exerciseName: "Paused squat",
    weight: 210,
    reps: 2,
    rpe: 8,
    e1rm: 240,
    date: "2024-01-03",
  }),
];
const mixedAverage = buildWeeklyE1rmSeries(
  mixedWeekSets,
  "squat",
  "weekly_average",
).find((point) => point.value !== null);
const mixedBest = buildWeeklyE1rmSeries(
  mixedWeekSets,
  "squat",
  "weekly_best",
).find((point) => point.value !== null);
assert.equal(mixedAverage?.value, 220, "Gemiddelde = mean(200,220,240)");
assert.equal(mixedBest?.value, 240, "Hoogste = max(200,220,240)");
assert.equal(
  mixedAverage?.sourceSet,
  null,
  "Gemiddelde points do not attach a single source set",
);

// Prefs persistence helpers — legacy variantFilters are dropped on load/save
assert.equal(
  statisticsOverviewPrefsKey("user-1"),
  "limitless.statistics.overview:user-1",
);
assert.deepEqual(
  loadStatisticsOverviewPrefs(null).chartModes,
  DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes,
);

if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  // Minimal localStorage shim for node test runs
  (globalThis as { localStorage: Storage }).localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: () => null,
    get length() {
      return store.size;
    },
  };
}

// Seed legacy prefs that still contain Primary–Quaternary filters
globalThis.localStorage.setItem(
  statisticsOverviewPrefsKey("coach-legacy"),
  JSON.stringify({
    variantFilters: {
      squat: "primary",
      bench: "secondary",
      deadlift: "tertiary",
    },
    chartModes: {
      ...DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes,
      squat: "raw",
    },
    period: { preset: "last_3_months" },
    liftFilter: "squat",
  }),
);

const migrated = loadStatisticsOverviewPrefs("coach-legacy");
assert.equal(migrated.chartModes.squat, "raw");
assert.equal(migrated.period.preset, "last_3_months");
assert.equal(migrated.liftFilter, "squat");
assert.equal(
  "variantFilters" in migrated,
  false,
  "legacy liftVariantFilter is not restored",
);

saveStatisticsOverviewPrefs("coach-1", {
  ...DEFAULT_STATISTICS_OVERVIEW_PREFS,
  chartModes: {
    ...DEFAULT_STATISTICS_OVERVIEW_PREFS.chartModes,
    squat: "raw",
  },
  period: { preset: "last_3_months" },
  liftFilter: "squat",
});

const restored = loadStatisticsOverviewPrefs("coach-1");
assert.equal(restored.chartModes.squat, "raw");
assert.equal(restored.period.preset, "last_3_months");
assert.equal(restored.liftFilter, "squat");
assert.equal("variantFilters" in restored, false);

console.log("statistics-tonnage-variants.test.ts: all assertions passed");
