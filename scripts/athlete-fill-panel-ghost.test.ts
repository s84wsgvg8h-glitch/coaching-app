import assert from "node:assert/strict";
import {
  getAthleteSetInputDisplayValue,
  shouldSkipAthleteGhostBlurSave,
} from "../lib/athleteFillPanelGhost";

assert.equal(
  getAthleteSetInputDisplayValue("180", true, true),
  "",
  "focused ghost hides cascaded value",
);
assert.equal(
  getAthleteSetInputDisplayValue("180", true, false),
  "180",
  "unfocused ghost shows cascaded value",
);
assert.equal(
  getAthleteSetInputDisplayValue("180", false, true),
  "180",
  "after edit ghost flag clears — show typed value",
);

assert.equal(
  shouldSkipAthleteGhostBlurSave({
    hadClearedGhostDisplay: true,
    value: "",
    isGhost: true,
  }),
  true,
);
assert.equal(
  shouldSkipAthleteGhostBlurSave({
    hadClearedGhostDisplay: true,
    value: "100",
    isGhost: true,
  }),
  false,
  "non-empty blur must persist even if isGhost stale",
);
assert.equal(
  shouldSkipAthleteGhostBlurSave({
    hadClearedGhostDisplay: true,
    value: "",
    isGhost: false,
  }),
  false,
  "cleared empty field on touched row should save",
);

console.log("athlete-fill-panel-ghost.test.ts: ok");