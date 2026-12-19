import assert from "node:assert/strict";
import {
  formatCanonicalSetMetrics,
  intensityPctFromCanonical,
  isCanonicalSetActive,
} from "../lib/canonicalSetRow";
import {
  estimateE1rmFromSet,
  parseSetNumber,
} from "../lib/exercisePrescription";

/** Raw Data / Statistics derived metrics — same canonical formatter. */
function estimateFromDisplay(weightText: string, repsText: string, rpeText: string) {
  return formatCanonicalSetMetrics({
    athleteWeight: weightText,
    athleteReps: repsText,
    athleteRpe: rpeText === "-" ? "" : rpeText,
  }).e1rm;
}

// Bug evidence: Deadlift 225 × 1 @ RPE 4 must not equal load (Brzycki 1-rep).
assert.equal(estimateE1rmFromSet(225, 1), 225, "Brzycki 1-rep equals load");
assert.equal(estimateFromDisplay("225", "1", "4"), 261);
assert.notEqual(estimateFromDisplay("225", "1", "4"), 225);

// Same load/reps at different RPE must diverge (was stuck at Brzycki 231).
assert.equal(estimateE1rmFromSet(205, 5), 231, "Brzycki 205×5");
assert.equal(estimateFromDisplay("205", "5", "4"), 263);
assert.equal(estimateFromDisplay("205", "5", "5"), 256);
assert.equal(estimateFromDisplay("205", "5", "6,5"), 247);
assert.notEqual(
  estimateFromDisplay("205", "5", "4"),
  estimateFromDisplay("205", "5", "6,5"),
);

// Intensity for submax single: weight/e1RM < 100%
const metrics = formatCanonicalSetMetrics({
  athleteWeight: "225",
  athleteReps: "1",
  athleteRpe: "4",
});
assert.equal(metrics.e1rm, 261);
assert.equal(metrics.tonnage, 225);
const intensity = intensityPctFromCanonical(metrics)!;
assert.ok(intensity < 90 && intensity > 80, `expected ~86%, got ${intensity}`);

// Prescribed RPE must NOT affect e1RM when athlete left RPE blank
const blankAthleteRpe = formatCanonicalSetMetrics({
  coachLoad: "150kg",
  coachReps: "3",
  athleteWeight: "150",
  athleteReps: "3",
  athleteRpe: "",
});
assert.equal(
  blankAthleteRpe.e1rm,
  estimateE1rmFromSet(150, 3),
  "blank athlete RPE → Brzycki, ignore coach RPE",
);
assert.equal(blankAthleteRpe.rpe, null);

// Coach kg fallback when athlete weight blank ON ACTIVE set (reps logged)
const coachFallback = formatCanonicalSetMetrics({
  coachLoad: "100kg",
  coachReps: "5",
  athleteWeight: "",
  athleteReps: "5",
  athleteRowExists: true,
});
assert.equal(coachFallback.isActive, true);
assert.equal(coachFallback.weight, 100);
assert.equal(coachFallback.tonnage, 500);

// Coach reps fallback when athlete logged weight but left reps blank (TTK deadlift case)
const coachRepsFallback = formatCanonicalSetMetrics({
  coachLoad: "225kg",
  coachReps: "1",
  exerciseName: "TTK deadlift",
  athleteWeight: "225",
  athleteReps: "",
  athleteRowExists: true,
});
assert.equal(coachRepsFallback.isActive, true);
assert.equal(coachRepsFallback.reps, 1);
assert.equal(coachRepsFallback.weight, 225);
assert.equal(coachRepsFallback.tonnage, 225);

// Active set with coach kg + coach reps when athlete only logged weight
const coachRepsWithCoachKg = formatCanonicalSetMetrics({
  coachLoad: "100kg",
  coachReps: "5",
  exerciseName: "Front squat",
  athleteWeight: "",
  athleteReps: "",
  athleteRowExists: true,
  athleteRpe: "7",
});
assert.equal(coachRepsWithCoachKg.weight, 100);
assert.equal(coachRepsWithCoachKg.reps, 5);
assert.equal(coachRepsWithCoachKg.tonnage, 500);

// Program-only prescription (no athlete row, never started) → no chart metrics
const neverStarted = formatCanonicalSetMetrics({
  coachLoad: "180kg",
  coachReps: "3",
  athleteWeight: "",
  athleteReps: "",
  athleteRpe: "",
  athleteRowExists: false,
});
assert.equal(neverStarted.isActive, false);
assert.equal(neverStarted.weight, null);
assert.equal(neverStarted.reps, null);
assert.equal(neverStarted.e1rm, null);
assert.equal(neverStarted.tonnage, null);
assert.equal(intensityPctFromCanonical(neverStarted), null);
assert.equal(
  isCanonicalSetActive({ coachLoad: "180kg", athleteRowExists: false }),
  false,
);

// Cleared athlete row (exists but empty) must not create phantom metrics
const cleared = formatCanonicalSetMetrics({
  coachLoad: "200kg",
  coachReps: "5",
  athleteWeight: "",
  athleteReps: "",
  athleteRpe: "",
  athleteRowExists: true,
});
assert.equal(cleared.isActive, false);
assert.equal(cleared.tonnage, null);
assert.equal(cleared.e1rm, null);

// Cascaded later set with persisted athlete weight still counts
const cascaded = formatCanonicalSetMetrics({
  coachLoad: "100kg",
  coachReps: "5",
  athleteWeight: "100",
  athleteReps: "5",
  athleteRpe: "",
});
assert.equal(cascaded.isActive, true);
assert.equal(cascaded.weight, 100);
assert.equal(cascaded.tonnage, 500);

// Fill-modal style parsers
assert.equal(parseSetNumber("6,5"), 6.5);
assert.equal(parseSetNumber("@10"), 10);
assert.equal(parseSetNumber("RPE 4"), 4);

console.log("raw-data-e1rm-rpe.test.ts: ok");
