import assert from "node:assert/strict";
import {
  mergeAthleteSetRowsWithDefaults,
  resolveEffectiveExerciseKgDisplay,
  resolveEffectiveSetWeight,
} from "../lib/athleteSetDefaults";

const exercise = {
  name: "Deadlift",
  reps: "1",
  rpe: "7.5",
  load: "260kg",
};

assert.equal(
  resolveEffectiveSetWeight(exercise, "265"),
  "265",
  "athlete override wins over coach load",
);

assert.equal(
  resolveEffectiveSetWeight(exercise, "265kg"),
  "265",
  "athlete kg suffix is normalized",
);

assert.equal(
  resolveEffectiveSetWeight(exercise, ""),
  "260",
  "empty athlete weight falls back to coach kg",
);

assert.equal(
  resolveEffectiveSetWeight(exercise, null),
  "260",
  "null athlete weight falls back to coach kg",
);

assert.equal(
  resolveEffectiveSetWeight({ load: "80%" }, ""),
  "80%",
  "percent prescription is preserved when athlete weight is empty",
);

assert.equal(
  resolveEffectiveExerciseKgDisplay({
    athleteAverageKg: "265",
    prescribedKg: "260",
  }),
  "265",
  "card display prefers athlete average",
);

assert.equal(
  resolveEffectiveExerciseKgDisplay({
    athleteAverageKg: "-",
    prescribedKg: "260",
  }),
  "260",
  "card display falls back to coach when athlete average is missing",
);

assert.equal(
  resolveEffectiveExerciseKgDisplay({
    athleteAverageKg: "-",
    prescribedKg: "",
  }),
  "-",
  "card display shows dash when neither value exists",
);

type TestSetRow = { set_number: number; reps: string; weight: string; rpe: string };

const filled = mergeAthleteSetRowsWithDefaults<TestSetRow>(
  { name: "TTK deadlift", reps: "1", rpe: "6.5", load: "225kg" },
  [],
  1,
);
assert.equal(filled[0]!.weight, "225", "fill panel seeds coach kg when no saved row");

const clearedSaved = mergeAthleteSetRowsWithDefaults(
  { name: "Deadlift", reps: "1", rpe: null, load: "225kg" },
  [{ set_number: 1, reps: "1", weight: "", rpe: "" }],
  1,
);
assert.equal(
  clearedSaved[0]!.weight,
  "",
  "saved row with empty athlete weight stays empty",
);

const override = mergeAthleteSetRowsWithDefaults(
  { name: "Deadlift", reps: "1", rpe: null, load: "225kg" },
  [{ set_number: 1, reps: "1", weight: "230", rpe: "" }],
  1,
);
assert.equal(override[0]?.weight, "230", "athlete override wins in fill merge");

console.log("athlete-set-weight-resolution.test.ts: ok");
