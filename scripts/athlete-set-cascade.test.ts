import assert from "node:assert/strict";
import {
  athleteSetFieldKey,
  cascadeAthleteSetField,
  collectTouchedAthleteSetFieldKeys,
  getCascadedRowsToPersist,
  isCascadedGhostField,
} from "../lib/athleteSetDefaults";

const emptyRows = [
  { set_number: 1, reps: "", weight: "", rpe: "" },
  { set_number: 2, reps: "", weight: "", rpe: "" },
  { set_number: 3, reps: "", weight: "", rpe: "" },
];

{
  const { rows, ghostKeys, cascadedKeys, sourceKey } = cascadeAthleteSetField(
    emptyRows,
    1,
    "weight",
    "180",
    new Set(),
  );

  assert.equal(sourceKey, "1:weight");
  assert.equal(rows[0]?.weight, "180");
  assert.equal(rows[1]?.weight, "180");
  assert.equal(rows[2]?.weight, "180");
  assert.deepEqual([...ghostKeys].sort(), ["2:weight", "3:weight"]);
  assert.deepEqual([...cascadedKeys].sort(), ["2:weight", "3:weight"]);
}

{
  const { rows, ghostKeys, cascadedKeys } = cascadeAthleteSetField(
    emptyRows,
    1,
    "rpe",
    "8",
    new Set(),
  );
  assert.deepEqual(
    rows.map((row) => row.rpe),
    ["8", "8", "8"],
  );
  assert.deepEqual([...ghostKeys].sort(), ["2:rpe", "3:rpe"]);
  assert.deepEqual([...cascadedKeys].sort(), ["2:rpe", "3:rpe"]);
}

{
  // Editing set 2 cascades to 3+ only
  const { rows, ghostKeys, cascadedKeys } = cascadeAthleteSetField(
    [
      { set_number: 1, reps: "", weight: "180", rpe: "" },
      { set_number: 2, reps: "", weight: "", rpe: "" },
      { set_number: 3, reps: "", weight: "", rpe: "" },
      { set_number: 4, reps: "", weight: "", rpe: "" },
    ],
    2,
    "weight",
    "190",
    new Set([athleteSetFieldKey(1, "weight")]),
  );

  assert.equal(rows[0]?.weight, "180");
  assert.equal(rows[1]?.weight, "190");
  assert.equal(rows[2]?.weight, "190");
  assert.equal(rows[3]?.weight, "190");
  assert.deepEqual([...ghostKeys].sort(), ["3:weight", "4:weight"]);
  assert.deepEqual([...cascadedKeys].sort(), ["3:weight", "4:weight"]);
}

{
  const touched = new Set([athleteSetFieldKey(2, "weight")]);
  const { rows, ghostKeys, cascadedKeys } = cascadeAthleteSetField(
    [
      { set_number: 1, reps: "", weight: "", rpe: "" },
      { set_number: 2, reps: "", weight: "190", rpe: "" },
      { set_number: 3, reps: "", weight: "", rpe: "" },
    ],
    1,
    "weight",
    "180",
    touched,
  );

  assert.equal(rows[1]?.weight, "190", "touched later set is not overwritten");
  assert.equal(rows[2]?.weight, "180");
  assert.deepEqual([...ghostKeys], ["3:weight"]);
  assert.deepEqual([...cascadedKeys], ["3:weight"]);
}

{
  // Clearing set 1 clears untouched sets below and marks them for persist
  const { rows, ghostKeys, cascadedKeys } = cascadeAthleteSetField(
    [
      { set_number: 1, reps: "", weight: "180", rpe: "" },
      { set_number: 2, reps: "", weight: "180", rpe: "" },
      { set_number: 3, reps: "", weight: "180", rpe: "" },
    ],
    1,
    "weight",
    "",
    new Set([athleteSetFieldKey(1, "weight")]),
  );

  assert.deepEqual(
    rows.map((row) => row.weight),
    ["", "", ""],
  );
  assert.equal(ghostKeys.size, 0);
  assert.deepEqual([...cascadedKeys].sort(), ["2:weight", "3:weight"]);
}

{
  // Clearing does not wipe athlete-touched lower sets
  const { rows, cascadedKeys } = cascadeAthleteSetField(
    [
      { set_number: 1, reps: "", weight: "180", rpe: "" },
      { set_number: 2, reps: "", weight: "190", rpe: "" },
      { set_number: 3, reps: "", weight: "180", rpe: "" },
    ],
    1,
    "weight",
    "",
    new Set([
      athleteSetFieldKey(1, "weight"),
      athleteSetFieldKey(2, "weight"),
    ]),
  );

  assert.equal(rows[1]?.weight, "190");
  assert.equal(rows[2]?.weight, "");
  assert.deepEqual([...cascadedKeys], ["3:weight"]);
}

{
  const touched = collectTouchedAthleteSetFieldKeys([
    { set_number: 1, reps: "5", weight: "180", rpe: "" },
    { set_number: 2, reps: "", weight: "", rpe: "7" },
  ]);

  assert.ok(touched.has("1:reps"));
  assert.ok(touched.has("1:weight"));
  assert.ok(touched.has("2:rpe"));
  assert.equal(touched.has("2:weight"), false);
}

{
  // Cascaded later sets that match set 1 stay untouched (ghost on reload)
  const touched = collectTouchedAthleteSetFieldKeys([
    { set_number: 1, reps: "8", weight: "100", rpe: "9" },
    { set_number: 2, reps: "8", weight: "100", rpe: "9" },
    { set_number: 3, reps: "8", weight: "100", rpe: "9" },
  ]);

  assert.ok(touched.has("1:reps"));
  assert.ok(touched.has("1:weight"));
  assert.ok(touched.has("1:rpe"));
  assert.equal(touched.has("2:reps"), false);
  assert.equal(touched.has("3:weight"), false);
  assert.equal(touched.has("2:rpe"), false);
}

{
  const touched = collectTouchedAthleteSetFieldKeys([
    { set_number: 1, reps: "8", weight: "100", rpe: "9" },
    { set_number: 2, reps: "6", weight: "100", rpe: "9" },
  ]);
  assert.ok(touched.has("2:reps"), "divergent later set is touched");
  assert.equal(touched.has("2:weight"), false);
}

{
  // Mid-cascade on reload: set2 edited, set3+ match set2 → only set2 touched below set1
  const touched = collectTouchedAthleteSetFieldKeys([
    { set_number: 1, reps: "", weight: "180", rpe: "" },
    { set_number: 2, reps: "", weight: "190", rpe: "" },
    { set_number: 3, reps: "", weight: "190", rpe: "" },
    { set_number: 4, reps: "", weight: "190", rpe: "" },
  ]);

  assert.ok(touched.has("1:weight"));
  assert.ok(touched.has("2:weight"));
  assert.equal(touched.has("3:weight"), false);
  assert.equal(touched.has("4:weight"), false);
}

{
  const touched = new Set(["1:reps"]);
  assert.equal(isCascadedGhostField(1, "reps", "8", touched), false);
  assert.equal(isCascadedGhostField(2, "reps", "8", touched), true);
  assert.equal(
    isCascadedGhostField(2, "reps", "8", new Set(["1:reps", "2:reps"])),
    false,
  );
  assert.equal(isCascadedGhostField(2, "reps", "", touched), false);
}

{
  const cascadedKeys = new Set(["2:reps", "3:reps"]);
  const rows = [
    { set_number: 1, reps: "5", weight: "", rpe: "" },
    { set_number: 2, reps: "5", weight: "", rpe: "" },
    { set_number: 3, reps: "5", weight: "", rpe: "" },
  ];
  const cascaded = getCascadedRowsToPersist(rows, 1, "reps", cascadedKeys);
  assert.equal(cascaded.length, 2);
  assert.equal(cascaded[0]?.set_number, 2);
  assert.equal(cascaded[1]?.set_number, 3);
}

{
  // Cleared cascade rows still persist
  const { rows, cascadedKeys } = cascadeAthleteSetField(
    [
      { set_number: 1, reps: "5", weight: "100", rpe: "" },
      { set_number: 2, reps: "5", weight: "100", rpe: "" },
      { set_number: 3, reps: "5", weight: "100", rpe: "" },
    ],
    1,
    "reps",
    "",
    new Set([athleteSetFieldKey(1, "reps")]),
  );
  const toPersist = getCascadedRowsToPersist(rows, 1, "reps", cascadedKeys);
  assert.equal(toPersist.length, 2);
  assert.equal(toPersist[0]?.reps, "");
  assert.equal(toPersist[1]?.reps, "");
}

console.log("athlete-set-cascade.test.ts: ok");
