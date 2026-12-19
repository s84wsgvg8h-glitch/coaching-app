import assert from "node:assert/strict";
import {
  averageAthleteLoadKg,
  buildCoachProgressionAutofillTexts,
  buildCoachProgressionRowAutofillTexts,
  buildCoachProgressionRows,
  formatCoachProgressionCellContent,
  getCoachProgressionAutofillCellText,
  normalizeProgressionAutofillSeedText,
} from "../lib/programWeek/progressionView";
import { parseIntensityInput } from "../lib/programWeek/intensityInput";
import type {
  AthleteExerciseSet,
  ProgramDay,
  ProgramExercise,
  ProgramWeek,
} from "../lib/programWeek/types";

const baseExercise: ProgramExercise = {
  id: "ex-1",
  program_day_id: "day-1",
  name: "Benchpress",
  sets: "3",
  reps: "5",
  load: "110kg",
  rpe: null,
  notes: null,
  exercise_number: 1,
};

function makeSet(weight: string, setNumber: number): AthleteExerciseSet {
  return {
    program_exercise_id: "ex-1",
    athlete_id: "athlete-1",
    set_number: setNumber,
    reps: "5",
    weight,
    rpe: null,
  };
}

assert.equal(averageAthleteLoadKg([makeSet("110", 1), makeSet("112,5", 2), makeSet("110", 3)]), 110.8);

const sameLoad = formatCoachProgressionCellContent(
  baseExercise,
  { showLoad: true, showReps: true, showRpe: false },
  [makeSet("110", 1), makeSet("110", 2), makeSet("110", 3)],
);
assert.equal(sameLoad.loadDiffers, false);
assert.equal(sameLoad.plainText, "110kg x 5");

const differentLoad = formatCoachProgressionCellContent(
  baseExercise,
  { showLoad: true, showReps: true, showRpe: false },
  [makeSet("110", 1), makeSet("112.5", 2), makeSet("110", 3)],
);
assert.equal(differentLoad.loadDiffers, true);
assert.equal(differentLoad.coachLoad, "110kg");
assert.equal(differentLoad.athleteLoad, "110,8kg");
assert.equal(differentLoad.plainText, "110kg · 110,8kg x 5");

const repsOnly = formatCoachProgressionCellContent(
  baseExercise,
  { showLoad: false, showReps: true, showRpe: true },
  [makeSet("110", 1)],
);
assert.equal(repsOnly.loadDiffers, false);
assert.equal(repsOnly.plainText, "5 -");

const percentExercise: ProgramExercise = {
  ...baseExercise,
  load: "-10%",
  rpe: null,
};

const loadOnlyPercent = formatCoachProgressionCellContent(
  percentExercise,
  { showLoad: true, showReps: false, showRpe: false },
);
assert.equal(loadOnlyPercent.plainText, "-");
assert.equal(loadOnlyPercent.loadDiffers, false);

const intensityOnlyPercent = formatCoachProgressionCellContent(
  percentExercise,
  { showLoad: false, showReps: false, showRpe: true },
);
assert.equal(intensityOnlyPercent.plainText, "-10%");

const percentWithAthleteKg = formatCoachProgressionCellContent(
  percentExercise,
  { showLoad: true, showReps: false, showRpe: false },
  [makeSet("80", 1), makeSet("80", 2)],
);
assert.equal(percentWithAthleteKg.loadDiffers, true);
assert.equal(percentWithAthleteKg.coachLoad, "-");
assert.equal(percentWithAthleteKg.athleteLoad, "80kg");
assert.equal(percentWithAthleteKg.plainText, "80kg");

assert.deepEqual(buildCoachProgressionAutofillTexts(["8", "", "", ""]), [
  "8",
  "8",
  "8",
  "8",
]);
assert.deepEqual(buildCoachProgressionAutofillTexts(["8", "8.5", "", ""]), [
  "8",
  "8.5",
  "9",
  "9.5",
]);
assert.deepEqual(buildCoachProgressionAutofillTexts(["5", "5,5", "-", "-"]), [
  "5",
  "5,5",
  "6",
  "6,5",
]);
assert.deepEqual(
  buildCoachProgressionAutofillTexts(["100", "102.5", "", ""]),
  ["100", "102.5", "105", "107.5"],
);
assert.equal(buildCoachProgressionAutofillTexts(["8", "9", "9.5", ""]), null);
assert.equal(buildCoachProgressionAutofillTexts(["", "-", "—"]), null);

// Seed left of selection (Excel-like): W1=7, select W2–5 → fill 7s
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["7", "", "", "", ""], 1, 4),
  ["7", "7", "7", "7"],
);
// Selection includes the seed
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["7", "", ""], 0, 2),
  ["7", "7", "7"],
);
// Pattern inside selection
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["8", "8.5", "", ""], 0, 3),
  ["8", "8.5", "9", "9.5"],
);
// Pattern seed left of blank selection
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["8", "8.5", "", ""], 2, 3),
  ["9", "9.5"],
);
// Leading via options on selection-only blanks
assert.deepEqual(
  buildCoachProgressionAutofillTexts(["", "", "", ""], {
    leadingTexts: ["7"],
  }),
  ["7", "7", "7", "7"],
);

// Display-style intensity seeds ("rpe 10") inside selection
assert.equal(normalizeProgressionAutofillSeedText("rpe 10"), "10");
assert.equal(normalizeProgressionAutofillSeedText("RPE 8.5"), "8.5");
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(
    ["rpe 10", "", "", "—", "-"],
    0,
    4,
  ),
  ["10", "10", "10", "10", "10"],
);
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["10", "", "", "", ""], 0, 4),
  ["10", "10", "10", "10", "10"],
);
assert.deepEqual(
  buildCoachProgressionRowAutofillTexts(["8.5", "", ""], 0, 2),
  ["8.5", "8.5", "8.5"],
);
assert.deepEqual(parseIntensityInput("rpe 10"), {
  rpe: "10",
  percentLoad: "",
});

const intensityOnly = {
  showLoad: false,
  showReps: false,
  showRpe: true,
};
assert.equal(
  getCoachProgressionAutofillCellText(
    { ...baseExercise, load: null, rpe: "10", reps: "10" },
    intensityOnly,
  ),
  "10",
);
assert.equal(
  getCoachProgressionAutofillCellText(
    { ...baseExercise, load: null, rpe: null, reps: "10" },
    intensityOnly,
  ),
  "",
);

// Same Saturday lift with different exercise_number across weeks must share one row.
{
  const week1: ProgramWeek = {
    id: "w1",
    program_block_id: "b1",
    title: "Week 1",
    week_number: 1,
  } as ProgramWeek;
  const week2: ProgramWeek = {
    id: "w2",
    program_block_id: "b1",
    title: "Week 2",
    week_number: 2,
  } as ProgramWeek;
  const day1: ProgramDay = {
    id: "d1",
    program_week_id: "w1",
    title: "Zaterdag",
    day_number: 6,
  } as ProgramDay;
  const day2: ProgramDay = {
    id: "d2",
    program_week_id: "w2",
    title: "Zaterdag",
    day_number: 7, // different day_number, same weekday title
  } as ProgramDay;

  const rows = buildCoachProgressionRows({
    weeks: [week1, week2],
    daysByWeek: { w1: [day1], w2: [day2] },
    exercisesByDay: {
      d1: [
        {
          id: "e1",
          program_day_id: "d1",
          name: "Paused deadlift",
          sets: "3",
          reps: "3",
          load: "210kg",
          rpe: null,
          notes: null,
          exercise_number: 5,
        } as ProgramExercise,
      ],
      d2: [
        {
          id: "e2",
          program_day_id: "d2",
          name: "Paused deadlift",
          sets: "3",
          reps: "3",
          load: "215kg",
          rpe: null,
          notes: null,
          exercise_number: 3,
        } as ProgramExercise,
      ],
    },
    athleteSetsByExerciseId: {},
  });

  const deadliftRows = rows.filter((row) =>
    row.baseName.toLowerCase().includes("paused deadlift"),
  );
  assert.equal(deadliftRows.length, 1);
  assert.equal(deadliftRows[0].cells.w1?.id, "e1");
  assert.equal(deadliftRows[0].cells.w2?.id, "e2");
}

// Two identical name+prescription rows on the same day stay separate.
{
  const week: ProgramWeek = {
    id: "w1",
    program_block_id: "b1",
    title: "Week 1",
    week_number: 1,
  } as ProgramWeek;
  const day: ProgramDay = {
    id: "d1",
    program_week_id: "w1",
    title: "Maandag",
    day_number: 1,
  } as ProgramDay;

  const rows = buildCoachProgressionRows({
    weeks: [week],
    daysByWeek: { w1: [day] },
    exercisesByDay: {
      d1: [
        {
          id: "e1",
          program_day_id: "d1",
          name: "Benchpress",
          sets: "1",
          reps: "2",
          load: "100kg",
          rpe: null,
          notes: null,
          exercise_number: 1,
        } as ProgramExercise,
        {
          id: "e2",
          program_day_id: "d1",
          name: "Benchpress",
          sets: "1",
          reps: "2",
          load: "105kg",
          rpe: null,
          notes: null,
          exercise_number: 2,
        } as ProgramExercise,
      ],
    },
    athleteSetsByExerciseId: {},
  });

  const benchRows = rows.filter((row) => row.baseName === "Benchpress");
  assert.equal(benchRows.length, 2);
}

console.log("progression-view.test.ts: all assertions passed");
