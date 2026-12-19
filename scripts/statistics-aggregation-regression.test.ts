import assert from "node:assert/strict";
import {
  buildLiftRpeChart,
  buildPrescribedVolumeChart,
  buildStatisticsSetRows,
  buildTonnageChartFromSetRows,
  dedupeLatestAthleteSets,
} from "../lib/statisticsChartData";
import {
  buildSharedE1rmWeekDomain,
  buildWeeklyE1rmSeries,
  isPlottableE1rmSet,
  isReliableE1rmSet,
  trimE1rmSeriesToPlottedRange,
} from "../lib/statisticsE1rm";
import { estimateE1rmFromSet } from "../lib/exercisePrescription";

const athleteId = "95f6db91-5509-4d17-959b-22a913fad44e";
const blockId = "block-4";
const weekId = "block-4-week-2";
const dayIds = ["d1", "d2", "d3"];
const squatExerciseIds = ["sq-ex-1", "sq-ex-2", "sq-ex-3"];

const blockWeekInput = {
  weekById: {
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 2",
      week_number: 2,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 4",
      start_date: "2025-10-06",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
};

// Block 4 W2: multiple logged squat sets in one week must sum tonnage (not max weight).
const multiSetRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatExerciseIds[0]!,
      athlete_id: athleteId,
      set_number: 1,
      reps: "1",
      weight: "225",
      rpe: "4",
    },
    {
      program_exercise_id: squatExerciseIds[0]!,
      athlete_id: athleteId,
      set_number: 2,
      reps: "5",
      weight: "180",
      rpe: "8",
    },
    {
      program_exercise_id: squatExerciseIds[1]!,
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "170",
      rpe: "7",
    },
    {
      program_exercise_id: squatExerciseIds[2]!,
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "160",
      rpe: "7",
    },
  ],
  exerciseById: Object.fromEntries(
    squatExerciseIds.map((id, index) => [
      id,
      {
        id,
        program_day_id: dayIds[index]!,
        name: "Squat",
        load: "180kg",
        reps: "5",
      },
    ]),
  ),
  dayById: Object.fromEntries(
    dayIds.map((id, index) => [
      id,
      { id, program_week_id: weekId, day_number: index + 1 },
    ]),
  ),
  ...blockWeekInput,
});

const expectedTonnage = 225 * 1 + 180 * 5 + 170 * 5 + 160 * 5;
const tonnagePoint = buildTonnageChartFromSetRows(multiSetRows, "squat")[0];
assert.equal(
  tonnagePoint?.value,
  expectedTonnage,
  "weekly squat tonnage sums every logged set in the program week",
);
assert.equal(
  tonnagePoint?.weekKey,
  `${blockId}:${weekId}`,
  "tonnage chart points keep canonical program weekKey",
);

// Weekly best must include submax singles (e.g. @ RPE 4) — not only isReliable (RPE ≥ 6).
const heavySubmax = multiSetRows.find((row) => row.weight === 225)!;
assert.ok(isPlottableE1rmSet(heavySubmax));
assert.equal(isReliableE1rmSet(heavySubmax), false, "RPE < 6 still plots in raw data");

const weeklyBest = buildWeeklyE1rmSeries(
  multiSetRows,
  "squat",
  "weekly_best",
).find((point) => point.weekKey === `${blockId}:${weekId}`);
const heavyE1rm = estimateE1rmFromSet(225, 1, 4);
assert.equal(
  weeklyBest?.value,
  heavyE1rm,
  "weekly max e1RM picks the heaviest logged set, incl. submax RPE",
);

// Dedupe aligns with Raw Data: newest row per set_number wins (clears stale duplicates).
const dedupedInput = dedupeLatestAthleteSets([
  {
    program_exercise_id: squatExerciseIds[0]!,
    athlete_id: athleteId,
    set_number: 2,
    reps: "5",
    weight: "180",
    rpe: "8",
    updated_at: "2025-10-10T10:00:00Z",
  },
  {
    program_exercise_id: squatExerciseIds[0]!,
    athlete_id: athleteId,
    set_number: 2,
    reps: "",
    weight: "",
    rpe: "",
    updated_at: "2025-10-12T10:00:00Z",
  },
]);
assert.equal(dedupedInput.length, 1);
assert.equal(dedupedInput[0]!.weight, "");

const fromDedupedRows = buildStatisticsSetRows({
  sets: dedupedInput,
  exerciseById: {
    [squatExerciseIds[0]!]: {
      id: squatExerciseIds[0]!,
      program_day_id: dayIds[0]!,
      name: "Squat",
      load: "180kg",
      reps: "5",
    },
  },
  dayById: {
    [dayIds[0]!]: { id: dayIds[0]!, program_week_id: weekId, day_number: 2 },
  },
  ...blockWeekInput,
});
assert.equal(
  fromDedupedRows.length,
  0,
  "latest cleared duplicate must not leave a stale active stats row",
);

const rpeSeries = buildLiftRpeChart(
  multiSetRows,
  "squat",
  undefined,
  undefined,
  buildSharedE1rmWeekDomain(multiSetRows, "primary", { lift: "squat" }),
);
assert.equal(
  rpeSeries[0]?.weekKey,
  `${blockId}:${weekId}`,
  "RPE chart keeps canonical program weekKey",
);
assert.equal(rpeSeries.length, 1, "single-week fixture has one aligned slot");
assert.ok(
  rpeSeries[0]!.averageRpe !== null && rpeSeries[0]!.peakRpe !== null,
  "avg and peak share the same week slot",
);

const sparseWeekId = "block-4-week-1";
const sparseRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squatExerciseIds[0]!,
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "180",
      rpe: "",
    },
    {
      program_exercise_id: squatExerciseIds[1]!,
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "190",
      rpe: "9",
    },
  ],
  exerciseById: {
    [squatExerciseIds[0]!]: {
      id: squatExerciseIds[0]!,
      program_day_id: dayIds[0]!,
      name: "Squat",
      load: "180kg",
      reps: "5",
    },
    [squatExerciseIds[1]!]: {
      id: squatExerciseIds[1]!,
      program_day_id: dayIds[1]!,
      name: "Squat",
      load: "190kg",
      reps: "5",
    },
  },
  dayById: {
    [dayIds[0]!]: { id: dayIds[0]!, program_week_id: sparseWeekId, day_number: 2 },
    [dayIds[1]!]: { id: dayIds[1]!, program_week_id: weekId, day_number: 2 },
  },
  ...blockWeekInput,
  weekById: {
    [sparseWeekId]: {
      id: sparseWeekId,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
    [weekId]: {
      id: weekId,
      program_block_id: blockId,
      title: "Week 2",
      week_number: 2,
    },
  },
});
const sparseDomain = buildSharedE1rmWeekDomain(sparseRows, "primary", {
  lift: "squat",
});
const sparseRpe = buildLiftRpeChart(
  sparseRows,
  "squat",
  undefined,
  undefined,
  sparseDomain,
);
assert.equal(sparseRpe.length, 2, "aligned RPE spans every squat week in domain");
assert.equal(sparseRpe[0]!.weekNumber, 1);
assert.equal(sparseRpe[0]!.averageRpe, null, "week without athlete RPE is a gap");
assert.equal(sparseRpe[0]!.peakRpe, null);
assert.ok(sparseRpe[1]!.peakRpe !== null, "week with RPE still plots peak");

const blockA = "block-a";
const blockB = "block-b";
const weekA1 = "week-a-1";
const weekA2 = "week-a-2";
const weekB1 = "week-b-1";
const weekB2 = "week-b-2";
const multiBlockRows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: "sq-1",
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "180",
      rpe: "7",
    },
    {
      program_exercise_id: "sq-2",
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "190",
      rpe: "8",
    },
    {
      program_exercise_id: "sq-3",
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "200",
      rpe: "9",
    },
    {
      program_exercise_id: "sq-4",
      athlete_id: athleteId,
      set_number: 1,
      reps: "5",
      weight: "210",
      rpe: "8.5",
    },
  ],
  exerciseById: {
    "sq-1": {
      id: "sq-1",
      program_day_id: "day-a1",
      name: "Squat",
      load: "180kg",
      reps: "5",
    },
    "sq-2": {
      id: "sq-2",
      program_day_id: "day-a2",
      name: "Squat",
      load: "190kg",
      reps: "5",
    },
    "sq-3": {
      id: "sq-3",
      program_day_id: "day-b1",
      name: "Squat",
      load: "200kg",
      reps: "5",
    },
    "sq-4": {
      id: "sq-4",
      program_day_id: "day-b2",
      name: "Squat",
      load: "210kg",
      reps: "5",
    },
  },
  dayById: {
    "day-a1": { id: "day-a1", program_week_id: weekA1, day_number: 1 },
    "day-a2": { id: "day-a2", program_week_id: weekA2, day_number: 1 },
    "day-b1": { id: "day-b1", program_week_id: weekB1, day_number: 1 },
    "day-b2": { id: "day-b2", program_week_id: weekB2, day_number: 1 },
  },
  weekById: {
    [weekA1]: {
      id: weekA1,
      program_block_id: blockA,
      title: "Week 1",
      week_number: 1,
    },
    [weekA2]: {
      id: weekA2,
      program_block_id: blockA,
      title: "Week 2",
      week_number: 2,
    },
    [weekB1]: {
      id: weekB1,
      program_block_id: blockB,
      title: "Week 1",
      week_number: 1,
    },
    [weekB2]: {
      id: weekB2,
      program_block_id: blockB,
      title: "Week 2",
      week_number: 2,
    },
  },
  blockById: {
    [blockA]: {
      id: blockA,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2025-01-06",
    },
    [blockB]: {
      id: blockB,
      athlete_id: athleteId,
      title: "Block 2",
      start_date: "2025-02-03",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const sharedMulti = buildSharedE1rmWeekDomain(multiBlockRows, "primary", {
  lift: "squat",
});
const trimmedE1rm = trimE1rmSeriesToPlottedRange(
  buildWeeklyE1rmSeries(
    multiBlockRows,
    "squat",
    "weekly_best",
    "primary",
    sharedMulti,
  ),
);
const alignedMultiRpe = buildLiftRpeChart(
  multiBlockRows,
  "squat",
  undefined,
  "primary",
  trimmedE1rm,
);
assert.equal(
  alignedMultiRpe.length,
  trimmedE1rm.length,
  "RPE chart must share trimmed e1RM week domain",
);
for (let index = 0; index < alignedMultiRpe.length; index += 1) {
  assert.equal(
    alignedMultiRpe[index]!.weekKey,
    trimmedE1rm[index]!.weekKey,
    "week order matches e1RM",
  );
  const peak = alignedMultiRpe[index]!.peakRpe;
  const avg = alignedMultiRpe[index]!.averageRpe;
  if (peak !== null) {
    assert.ok(avg !== null, "avg must be set whenever peak RPE exists");
  }
}

const prescribedInput = {
  athleteId,
  exerciseById: Object.fromEntries(
    squatExerciseIds.map((id, index) => [
      id,
      {
        id,
        program_day_id: dayIds[index]!,
        name: index === 0 ? "Squat" : index === 1 ? "Paused squat" : "Squat with bands",
        sets: String(index === 0 ? 2 : 3),
        load: "75%",
        reps: index === 2 ? "3" : "5",
      },
    ]),
  ),
  dayById: Object.fromEntries(
    dayIds.map((id, index) => [
      id,
      { id, program_week_id: weekId, day_number: index + 1 },
    ]),
  ),
  ...blockWeekInput,
};

const prescribedSets = buildPrescribedVolumeChart(
  prescribedInput,
  "squat",
  "sets",
);
assert.equal(prescribedSets.length, 1);
assert.equal(prescribedSets[0]!.value, 2 + 3 + 3);

const prescribedReps = buildPrescribedVolumeChart(
  prescribedInput,
  "squat",
  "reps",
);
assert.equal(prescribedReps[0]!.value, 2 * 5 + 3 * 5 + 3 * 3);

console.log("statistics-aggregation-regression.test.ts: ok");