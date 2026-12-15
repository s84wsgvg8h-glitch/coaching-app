import assert from "node:assert/strict";
import {
  buildStatisticsSetRows,
  type StatisticsSetRow,
} from "../lib/statisticsChartData";
import {
  alignE1rmSeriesToDomain,
  buildSharedE1rmWeekDomain,
  buildWeeklyE1rmSeries,
  filterE1rmRows,
  findE1rmPrIndex,
  isReliableE1rmSet,
  trimE1rmSeriesToPlottedRange,
} from "../lib/statisticsE1rm";
import {
  categorizeLift,
  matchesLiftVariantFilter,
} from "../lib/statisticsLiftCatalog";
import { estimateE1rmFromSet } from "../lib/exercisePrescription";

// --- Competition classification: bare "squat" must not match variants ---
const paused = categorizeLift("Paused squat");
assert.ok(paused);
assert.equal(paused.isCompetition, false, "Paused squat is not competition");
assert.equal(paused.tier, "secondary");
assert.equal(matchesLiftVariantFilter(paused, "primary"), false);
assert.equal(matchesLiftVariantFilter(paused, "secondary"), true);
assert.equal(
  matchesLiftVariantFilter(paused, "tertiary"),
  true,
  "tier filters are cumulative: secondary lifts match through tertiary+",
);
const pausedDl = categorizeLift("Paused deadlift");
assert.ok(pausedDl);
assert.equal(pausedDl.tier, "secondary");
assert.equal(matchesLiftVariantFilter(pausedDl, "primary"), false);
assert.equal(matchesLiftVariantFilter(pausedDl, "secondary"), true);

// Aron Block 4–5 hinge work: "Paused rdl's" must classify as deadlift tertiary
const pausedRdls = categorizeLift("Paused rdl's");
assert.ok(pausedRdls, "Paused rdl's must not be treated as accessory");
assert.equal(pausedRdls.lift, "deadlift");
assert.equal(pausedRdls.tier, "tertiary");
assert.equal(matchesLiftVariantFilter(pausedRdls, "secondary"), false);
assert.equal(matchesLiftVariantFilter(pausedRdls, "tertiary"), true);

const romanian = categorizeLift("Romanian deadlift");
assert.ok(romanian);
assert.equal(romanian.lift, "deadlift");
assert.equal(romanian.tier, "tertiary");

const plainRdl = categorizeLift("RDL");
assert.ok(plainRdl);
assert.equal(plainRdl.lift, "deadlift");
assert.equal(plainRdl.tier, "tertiary");

const tempo = categorizeLift("Tempo squat");
assert.ok(tempo);
assert.equal(tempo.isCompetition, false);
assert.equal(tempo.tier, "tertiary");

const front = categorizeLift("Front squat");
assert.ok(front);
assert.equal(front.isCompetition, false);
assert.equal(front.tier, "tertiary");

const squat = categorizeLift("Squat");
assert.ok(squat);
assert.equal(squat.isCompetition, true);
assert.equal(squat.tier, "primary");

const back = categorizeLift("Back squat");
assert.ok(back);
assert.equal(back.isCompetition, true);
assert.equal(back.tier, "primary");

const pausedBench = categorizeLift("Paused bench");
assert.ok(pausedBench);
assert.equal(pausedBench.isCompetition, true, "Paused bench stays competition");
assert.equal(pausedBench.tier, "primary");

const benchpress = categorizeLift("Benchpress");
assert.ok(benchpress);
assert.equal(
  benchpress.isCompetition,
  true,
  "Benchpress (one word) is competition — Aron Quartel naming",
);
assert.equal(benchpress.tier, "primary");

const threeThirty = categorizeLift("330 Benchpress");
assert.ok(threeThirty);
assert.equal(
  threeThirty.isCompetition,
  false,
  "330 Benchpress stays a variant",
);
assert.equal(threeThirty.tier, "quaternary");

const closeGrip = categorizeLift("Close grip bench");
assert.ok(closeGrip);
assert.equal(closeGrip.isCompetition, false);
assert.equal(closeGrip.tier, "secondary");
assert.equal(pausedDl.isCompetition, false);

// --- Omar Block 2 W1 reproduction: Paused squat 150×3 @6 → Brzycki 159 ---
assert.equal(estimateE1rmFromSet(150, 3), 159, "Brzycki produced the bad chart point");
assert.equal(estimateE1rmFromSet(150, 3, 6), 174, "RPE-aware e1RM for same set");

const athleteId = "95f6db91-5509-4d17-959b-22a913fad44e";
const blockId = "134525ed-7ba4-486d-be94-32ac8177a3ce";
const weekId = "1d765df0-7466-4032-8cf4-731ca96bf1fe";
const dayId = "day-b2-w1-d3";
const pausedExerciseId = "1b83fa05-e705-4da6-85c7-bdfba78e7cee";
const squatExerciseId = "bb6625b8-29e1-4ca9-8422-a99acda51908";

const rows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: pausedExerciseId,
      athlete_id: athleteId,
      reps: "3",
      weight: "150",
      rpe: "5",
    },
    {
      program_exercise_id: pausedExerciseId,
      athlete_id: athleteId,
      reps: "3",
      weight: "150",
      rpe: "5",
    },
    {
      program_exercise_id: pausedExerciseId,
      athlete_id: athleteId,
      reps: "3",
      weight: "150",
      rpe: "6",
    },
  ],
  exerciseById: {
    [pausedExerciseId]: {
      id: pausedExerciseId,
      program_day_id: dayId,
      name: "Paused squat",
      load: "145kg",
      reps: "3",
      rpe: "5",
    },
  },
  dayById: {
    [dayId]: { id: dayId, program_week_id: weekId, day_number: 3 },
  },
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-08-24",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

assert.equal(rows.length, 3);
const rpe6Row = rows.find((row) => row.rpe === 6);
assert.ok(rpe6Row);
assert.equal(rpe6Row.e1rm, 174, "stats rows use RPE-aware e1RM");
assert.ok(isReliableE1rmSet(rpe6Row));

const competitionRows = filterE1rmRows(rows, {
  lift: "squat",
  variantFilter: "primary",
});
assert.equal(
  competitionRows.length,
  0,
  "Paused squat must not enter competition-only weekly peak",
);

const competitionSeries = buildWeeklyE1rmSeries(
  rows,
  "squat",
  "weekly_best",
  "primary",
);
assert.equal(
  competitionSeries.length,
  0,
  "no competition weekly peak for Omar Block 2 W1",
);

// Aron: Benchpress must produce competition weekly peaks (KPI + chart same pipeline)
const aronBenchExerciseId = "aron-benchpress-ex";
const aronRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: aronBenchExerciseId,
      athlete_id: athleteId,
      reps: "3",
      weight: "125",
      rpe: "8",
    },
    {
      program_exercise_id: aronBenchExerciseId,
      athlete_id: athleteId,
      reps: "1",
      weight: "140",
      rpe: "9",
    },
  ],
  exerciseById: {
    [aronBenchExerciseId]: {
      id: aronBenchExerciseId,
      program_day_id: dayId,
      name: "Benchpress",
      load: "125kg",
      reps: "3",
      rpe: "8",
    },
  },
  dayById: {
    [dayId]: { id: dayId, program_week_id: weekId, day_number: 3 },
  },
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-08-24",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const aronCompetition = buildWeeklyE1rmSeries(
  aronRows,
  "bench",
  "weekly_best",
  "primary",
);
assert.equal(
  aronCompetition.length,
  1,
  "Benchpress competition series must not be empty",
);
assert.ok(
  (aronCompetition[0]!.value ?? 0) >= 140,
  "Benchpress weekly peak includes heavy single",
);

const secondarySeries = buildWeeklyE1rmSeries(
  rows as StatisticsSetRow[],
  "squat",
  "weekly_best",
  "secondary",
);
assert.equal(secondarySeries.length, 1);
assert.equal(
  secondarySeries[0]!.value,
  Math.max(
    estimateE1rmFromSet(150, 3, 5) ?? 0,
    estimateE1rmFromSet(150, 3, 6) ?? 0,
  ),
  "weekly best includes logged submax sets (RPE < 6), not only reliability-gated",
);

// Athlete-first weight: empty athlete weight falls back to prescribed kg
const prescribedFallback = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatExerciseId,
      athlete_id: athleteId,
      reps: "4",
      weight: "",
      rpe: "7",
    },
  ],
  exerciseById: {
    [squatExerciseId]: {
      id: squatExerciseId,
      program_day_id: dayId,
      name: "Squat",
      load: "152.5kg",
      reps: "4",
      rpe: "4",
    },
  },
  dayById: {
    [dayId]: { id: dayId, program_week_id: weekId, day_number: 3 },
  },
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-08-24",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

assert.equal(prescribedFallback[0]!.weight, 152.5);
assert.equal(
  prescribedFallback[0]!.e1rm,
  estimateE1rmFromSet(152.5, 4, 7),
);

// Shared X-axis: sparse squat/deadlift must span the same weeks as dense bench
const week1Id = "week-shared-1";
const week2Id = "week-shared-2";
const week3Id = "week-shared-3";
const blockSharedId = "block-shared-1";
const day1Id = "day-shared-1";
const day2Id = "day-shared-2";
const day3Id = "day-shared-3";
const squatEx = "ex-shared-squat";
const benchExW1 = "ex-shared-bench-w1";
const benchExW2 = "ex-shared-bench-w2";
const benchExW3 = "ex-shared-bench-w3";
const deadliftEx = "ex-shared-dl";

const sharedAxisRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "200",
      rpe: "8",
    },
    {
      program_exercise_id: benchExW1,
      athlete_id: athleteId,
      reps: "1",
      weight: "140",
      rpe: "8",
    },
    {
      program_exercise_id: benchExW2,
      athlete_id: athleteId,
      reps: "1",
      weight: "145",
      rpe: "8",
    },
    {
      program_exercise_id: benchExW3,
      athlete_id: athleteId,
      reps: "1",
      weight: "150",
      rpe: "8",
    },
    {
      program_exercise_id: deadliftEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "250",
      rpe: "8",
    },
  ],
  exerciseById: {
    [squatEx]: {
      id: squatEx,
      program_day_id: day1Id,
      name: "Squat",
      load: "200kg",
      reps: "1",
      rpe: "8",
    },
    [benchExW1]: {
      id: benchExW1,
      program_day_id: day1Id,
      name: "Bench",
      load: "140kg",
      reps: "1",
      rpe: "8",
    },
    [benchExW2]: {
      id: benchExW2,
      program_day_id: day2Id,
      name: "Bench",
      load: "145kg",
      reps: "1",
      rpe: "8",
    },
    [benchExW3]: {
      id: benchExW3,
      program_day_id: day3Id,
      name: "Bench",
      load: "150kg",
      reps: "1",
      rpe: "8",
    },
    [deadliftEx]: {
      id: deadliftEx,
      program_day_id: day3Id,
      name: "Deadlift",
      load: "250kg",
      reps: "1",
      rpe: "8",
    },
  },
  dayById: {
    [day1Id]: { id: day1Id, program_week_id: week1Id, day_number: 1 },
    [day2Id]: { id: day2Id, program_week_id: week2Id, day_number: 1 },
    [day3Id]: { id: day3Id, program_week_id: week3Id, day_number: 1 },
  },
  weekById: {
    [week1Id]: {
      id: week1Id,
      program_block_id: blockSharedId,
      title: "Week 1",
      week_number: 1,
    },
    [week2Id]: {
      id: week2Id,
      program_block_id: blockSharedId,
      title: "Week 2",
      week_number: 2,
    },
    [week3Id]: {
      id: week3Id,
      program_block_id: blockSharedId,
      title: "Week 3",
      week_number: 3,
    },
  },
  blockById: {
    [blockSharedId]: {
      id: blockSharedId,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2026-01-05",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const sharedDomain = buildSharedE1rmWeekDomain(sharedAxisRows, "primary");
assert.equal(sharedDomain.length, 3, "shared domain spans all SBD weeks");

const squatAligned = buildWeeklyE1rmSeries(
  sharedAxisRows,
  "squat",
  "weekly_best",
  "primary",
);
const benchAligned = buildWeeklyE1rmSeries(
  sharedAxisRows,
  "bench",
  "weekly_best",
  "primary",
);
const deadliftAligned = buildWeeklyE1rmSeries(
  sharedAxisRows,
  "deadlift",
  "weekly_best",
  "primary",
);

assert.equal(squatAligned.length, 3, "squat uses full shared axis");
assert.equal(benchAligned.length, 3, "bench uses full shared axis");
assert.equal(deadliftAligned.length, 3, "deadlift uses full shared axis");
assert.deepEqual(
  squatAligned.map((point) => point.weekNumber),
  [1, 2, 3],
);
assert.equal(squatAligned[0]!.value, estimateE1rmFromSet(200, 1, 8));
assert.equal(squatAligned[1]!.value, null, "missing squat week stays null");
assert.equal(squatAligned[2]!.value, null);
assert.equal(deadliftAligned[0]!.value, null);
assert.equal(deadliftAligned[2]!.value, estimateE1rmFromSet(250, 1, 8));

const realigned = alignE1rmSeriesToDomain(
  [{ ...squatAligned[0]!, weekKey: squatAligned[0]!.weekKey }],
  sharedDomain,
);
assert.equal(realigned.length, 3);
assert.equal(realigned.filter((point) => point.value !== null).length, 1);

// PR badge: max value, not last non-null (Aron squat regression)
assert.equal(
  findE1rmPrIndex([
    { value: 200 },
    { value: 260 },
    { value: null },
    { value: 248 },
    { value: null },
  ]),
  1,
  "PR index is the max e1RM week, not the last plotted point",
);
assert.equal(findE1rmPrIndex([{ value: null }, { value: null }]), undefined);

// Trailing squat after null gap + blank athlete RPE (prescribed RPE < 6)
const week4Id = "week-shared-4";
const day4Id = "day-shared-4";
const squatExLate = "ex-shared-squat-late";
const trailingRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "245",
      rpe: "9",
    },
    {
      program_exercise_id: benchExW2,
      athlete_id: athleteId,
      reps: "1",
      weight: "145",
      rpe: "8",
    },
    {
      program_exercise_id: benchExW3,
      athlete_id: athleteId,
      reps: "1",
      weight: "150",
      rpe: "8",
    },
    {
      program_exercise_id: squatExLate,
      athlete_id: athleteId,
      reps: "3",
      weight: "200",
      rpe: "",
    },
  ],
  exerciseById: {
    [squatEx]: {
      id: squatEx,
      program_day_id: day1Id,
      name: "Squat",
      load: "245kg",
      reps: "1",
      rpe: "9",
    },
    [benchExW2]: {
      id: benchExW2,
      program_day_id: day2Id,
      name: "Bench",
      load: "145kg",
      reps: "1",
      rpe: "8",
    },
    [benchExW3]: {
      id: benchExW3,
      program_day_id: day3Id,
      name: "Bench",
      load: "150kg",
      reps: "1",
      rpe: "8",
    },
    [squatExLate]: {
      id: squatExLate,
      program_day_id: day4Id,
      name: "Squat",
      load: "200kg",
      reps: "3",
      // Prescribed RPE < 6 must NOT exclude athlete blank-RPE logged set
      rpe: "4",
    },
  },
  dayById: {
    [day1Id]: { id: day1Id, program_week_id: week1Id, day_number: 1 },
    [day2Id]: { id: day2Id, program_week_id: week2Id, day_number: 1 },
    [day3Id]: { id: day3Id, program_week_id: week3Id, day_number: 1 },
    [day4Id]: { id: day4Id, program_week_id: week4Id, day_number: 1 },
  },
  weekById: {
    [week1Id]: {
      id: week1Id,
      program_block_id: blockSharedId,
      title: "Week 1",
      week_number: 1,
    },
    [week2Id]: {
      id: week2Id,
      program_block_id: blockSharedId,
      title: "Week 2",
      week_number: 2,
    },
    [week3Id]: {
      id: week3Id,
      program_block_id: blockSharedId,
      title: "Week 3",
      week_number: 3,
    },
    [week4Id]: {
      id: week4Id,
      program_block_id: blockSharedId,
      title: "Week 4",
      week_number: 4,
    },
  },
  blockById: {
    [blockSharedId]: {
      id: blockSharedId,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2026-01-05",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const trailingSquat = buildWeeklyE1rmSeries(
  trailingRows,
  "squat",
  "weekly_best",
  "primary",
);
assert.equal(trailingSquat.length, 4, "shared axis includes trailing squat week");
assert.equal(trailingSquat[1]!.value, null);
assert.equal(trailingSquat[2]!.value, null);
assert.ok(
  trailingSquat[3]!.value !== null,
  "blank athlete RPE must not inherit prescribed RPE < 6 and drop trailing squat",
);
assert.equal(
  findE1rmPrIndex(trailingSquat),
  0,
  "early peak still wins PR over trailing lower week",
);

assert.equal(
  trailingRows.find((row) => row.exerciseName === "Squat" && row.weekNumber === 4)
    ?.rpe,
  null,
  "stats RPE is athlete-only",
);
assert.ok(
  isReliableE1rmSet(
    trailingRows.find(
      (row) => row.exerciseName === "Squat" && row.weekNumber === 4,
    )!,
  ),
  "null athlete RPE stays reliable",
);

// Multi-block continuation: competition DL early + paused DL later (Aron pattern)
const dlBlock1Id = "dl-block-1";
const dlBlock2Id = "dl-block-2";
const dlWeek1Id = "dl-week-1";
const dlWeek2Id = "dl-week-2";
const dlDay1Id = "dl-day-1";
const dlDay2Id = "dl-day-2";
const dlCompEx = "dl-comp-ex";
const dlPausedEx = "dl-paused-ex";
const benchGapEx = "dl-bench-gap-ex";

const multiBlockDlRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: dlCompEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "250",
      rpe: "8",
    },
    {
      program_exercise_id: benchGapEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "140",
      rpe: "8",
    },
    {
      program_exercise_id: dlPausedEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "220",
      rpe: "6",
    },
  ],
  exerciseById: {
    [dlCompEx]: {
      id: dlCompEx,
      program_day_id: dlDay1Id,
      name: "Deadlift",
      load: "250kg",
      reps: "1",
      rpe: "8",
    },
    [benchGapEx]: {
      id: benchGapEx,
      program_day_id: dlDay1Id,
      name: "Bench",
      load: "140kg",
      reps: "1",
      rpe: "8",
    },
    [dlPausedEx]: {
      id: dlPausedEx,
      program_day_id: dlDay2Id,
      name: "Paused deadlift",
      load: "220kg",
      reps: "1",
      rpe: "6",
    },
  },
  dayById: {
    [dlDay1Id]: { id: dlDay1Id, program_week_id: dlWeek1Id, day_number: 1 },
    [dlDay2Id]: { id: dlDay2Id, program_week_id: dlWeek2Id, day_number: 1 },
  },
  weekById: {
    [dlWeek1Id]: {
      id: dlWeek1Id,
      program_block_id: dlBlock1Id,
      title: "Week 1",
      week_number: 1,
    },
    [dlWeek2Id]: {
      id: dlWeek2Id,
      program_block_id: dlBlock2Id,
      title: "Week 2",
      week_number: 2,
    },
  },
  blockById: {
    [dlBlock1Id]: {
      id: dlBlock1Id,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2026-06-23",
    },
    [dlBlock2Id]: {
      id: dlBlock2Id,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-07-28",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const dlPrimaryOnly = buildWeeklyE1rmSeries(
  multiBlockDlRows,
  "deadlift",
  "weekly_best",
  "primary",
);
assert.equal(dlPrimaryOnly.filter((p) => p.value !== null).length, 1);
assert.ok(dlPrimaryOnly[0]!.value !== null);
assert.equal(
  dlPrimaryOnly[1]?.value ?? null,
  null,
  "primary-only still excludes paused deadlift",
);

const dlThroughSecondary = buildWeeklyE1rmSeries(
  multiBlockDlRows,
  "deadlift",
  "weekly_best",
  "secondary",
);
assert.equal(
  dlThroughSecondary.filter((p) => p.value !== null).length,
  2,
  "through-secondary keeps deadlift line across blocks when later weeks are paused",
);
assert.ok(dlThroughSecondary[0]!.value !== null);
assert.ok(dlThroughSecondary[1]!.value !== null);
assert.equal(
  findE1rmPrIndex(dlThroughSecondary),
  0,
  "PR stays on max competition peak, not later paused week",
);

// Single-lift charts trim trailing shared-domain weeks so the plot fills
const dlAlignedFull = buildWeeklyE1rmSeries(
  multiBlockDlRows,
  "deadlift",
  "weekly_best",
  "secondary",
);
assert.ok(dlAlignedFull.length >= 2);
const dlTrimmed = trimE1rmSeriesToPlottedRange(dlAlignedFull);
assert.ok(dlTrimmed[0]!.value !== null);
assert.ok(dlTrimmed[dlTrimmed.length - 1]!.value !== null);
assert.ok(dlTrimmed.length <= dlAlignedFull.length);
assert.deepEqual(
  trimE1rmSeriesToPlottedRange([
    { ...dlAlignedFull[0]!, value: null, weekKey: "lead" },
    { ...dlAlignedFull[0]!, value: 250, weekKey: "a" },
    { ...dlAlignedFull[0]!, value: null, weekKey: "b" },
    { ...dlAlignedFull[0]!, value: 220, weekKey: "c" },
    { ...dlAlignedFull[0]!, value: null, weekKey: "trail" },
  ]).map((point) => point.value),
  [250, null, 220],
  "keeps internal null gaps; drops leading/trailing empties",
);

// Later-block Paused rdl's (Aron Block 4–5 pattern) must extend the deadlift series
const dlBlock3Id = "dl-block-3";
const dlWeek3Id = "dl-week-3";
const dlDay3Id = "dl-day-3";
const dlRdlEx = "dl-rdl-ex";
const multiBlockWithRdl = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: dlCompEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "250",
      rpe: "8",
    },
    {
      program_exercise_id: dlPausedEx,
      athlete_id: athleteId,
      reps: "1",
      weight: "220",
      rpe: "6",
    },
    {
      program_exercise_id: dlRdlEx,
      athlete_id: athleteId,
      reps: "5",
      weight: "180",
      rpe: "8",
    },
  ],
  exerciseById: {
    [dlCompEx]: {
      id: dlCompEx,
      program_day_id: dlDay1Id,
      name: "Deadlift",
      load: "250kg",
      reps: "1",
      rpe: "8",
    },
    [dlPausedEx]: {
      id: dlPausedEx,
      program_day_id: dlDay2Id,
      name: "Paused deadlift",
      load: "220kg",
      reps: "1",
      rpe: "6",
    },
    [dlRdlEx]: {
      id: dlRdlEx,
      program_day_id: dlDay3Id,
      name: "Paused rdl's",
      load: "180kg",
      reps: "5",
      rpe: "8",
    },
  },
  dayById: {
    [dlDay1Id]: { id: dlDay1Id, program_week_id: dlWeek1Id, day_number: 1 },
    [dlDay2Id]: { id: dlDay2Id, program_week_id: dlWeek2Id, day_number: 1 },
    [dlDay3Id]: { id: dlDay3Id, program_week_id: dlWeek3Id, day_number: 1 },
  },
  weekById: {
    [dlWeek1Id]: {
      id: dlWeek1Id,
      program_block_id: dlBlock1Id,
      title: "Week 1",
      week_number: 1,
    },
    [dlWeek2Id]: {
      id: dlWeek2Id,
      program_block_id: dlBlock2Id,
      title: "Week 2",
      week_number: 2,
    },
    [dlWeek3Id]: {
      id: dlWeek3Id,
      program_block_id: dlBlock3Id,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [dlBlock1Id]: {
      id: dlBlock1Id,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2026-06-23",
    },
    [dlBlock2Id]: {
      id: dlBlock2Id,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-07-28",
    },
    [dlBlock3Id]: {
      id: dlBlock3Id,
      athlete_id: athleteId,
      title: "Block 4",
      start_date: "2026-09-21",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const dlThroughTertiary = buildWeeklyE1rmSeries(
  multiBlockWithRdl,
  "deadlift",
  "weekly_best",
  "tertiary",
);
assert.equal(
  dlThroughTertiary.filter((point) => point.value !== null).length,
  3,
  "through-tertiary includes competition, paused DL, and Paused rdl's",
);
const dlRdlTrimmed = trimE1rmSeriesToPlottedRange(dlThroughTertiary);
assert.equal(dlRdlTrimmed.length, 3);
assert.ok(
  dlRdlTrimmed[dlRdlTrimmed.length - 1]!.value !== null,
  "domain trim keeps later RDL weeks after inclusion",
);

// Cleared / never-started athlete rows must not create phantom Statistics rows
const clearedPhantom = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatExerciseId,
      athlete_id: athleteId,
      reps: "",
      weight: "",
      rpe: "",
    },
  ],
  exerciseById: {
    [squatExerciseId]: {
      id: squatExerciseId,
      program_day_id: dayId,
      name: "Squat",
      load: "152.5kg",
      reps: "4",
      rpe: "7",
    },
  },
  dayById: {
    [dayId]: { id: dayId, program_week_id: weekId, day_number: 3 },
  },
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-08-24",
    },
  },
  referenceMaxes: { squat: 200, bench: null, deadlift: null },
});
assert.equal(
  clearedPhantom.length,
  0,
  "fully cleared set must not feed Statistics",
);

// Intensity path = 1RM-in-effect (not profile max / Epley)
const intensityPathRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatExerciseId,
      athlete_id: athleteId,
      reps: "1",
      weight: "180",
      rpe: "8",
    },
  ],
  exerciseById: {
    [squatExerciseId]: {
      id: squatExerciseId,
      program_day_id: dayId,
      name: "Squat",
      load: "180kg",
      reps: "1",
      rpe: "8",
    },
  },
  dayById: {
    [dayId]: { id: dayId, program_week_id: weekId, day_number: 3 },
  },
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2026-08-24",
    },
  },
  // Deliberately wrong profile max — must NOT drive intensityPct
  referenceMaxes: { squat: 400, bench: null, deadlift: null },
});
assert.equal(intensityPathRows.length, 1);
const expectedRounded =
  Math.round((180 / intensityPathRows[0]!.e1rm!) * 1000) / 10;
assert.equal(
  intensityPathRows[0]!.intensityPct,
  expectedRounded,
  "intensity uses 1RM-in-effect / set e1RM, not profile max 400",
);
assert.notEqual(
  intensityPathRows[0]!.intensityPct,
  Math.round((180 / 400) * 1000) / 10,
  "must not use profile max 400",
);

// Program-only coach kg (no athlete_exercise_sets) must not feed Statistics e1RM/tonnage
const ttkExerciseId = "ex-ttk-dl";
const ttkDayId = "day-ttk";
const ttkWeekId = "week-ttk";
const ttkBlockId = "block-ttk";
const ttkAthleteId = "athlete-ttk";

const prescribedOnlyRows = buildStatisticsSetRows({
  sets: [],
  exerciseById: {
    [ttkExerciseId]: {
      id: ttkExerciseId,
      program_day_id: ttkDayId,
      name: "TTK deadlift",
      sets: "1",
      load: "225kg",
      reps: "1",
      rpe: "6.5",
    },
  },
  dayById: {
    [ttkDayId]: { id: ttkDayId, program_week_id: ttkWeekId, day_number: 2 },
  },
  weekById: {
    [ttkWeekId]: {
      id: ttkWeekId,
      program_block_id: ttkBlockId,
      title: "Week 3",
      week_number: 3,
    },
  },
  blockById: {
    [ttkBlockId]: {
      id: ttkBlockId,
      athlete_id: ttkAthleteId,
      title: "Block 4",
      start_date: "2025-09-01",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

assert.equal(prescribedOnlyRows.length, 0);

console.log("statistics-e1rm-alignment.test.ts: ok");
