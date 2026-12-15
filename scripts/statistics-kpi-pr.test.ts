import assert from "node:assert/strict";
import { buildStatisticsSetRows } from "../lib/statisticsChartData";
import {
  buildWeeklyE1rmSeries,
  findE1rmPrIndex,
  trimE1rmSeriesToPlottedRange,
} from "../lib/statisticsE1rm";
import { buildOverviewKpis } from "../lib/statisticsOverview";
import { estimateE1rmFromSet } from "../lib/exercisePrescription";

const athleteId = "athlete-kpi";
const blockId = "block-kpi";
const week1 = "week-kpi-1";
const week2 = "week-kpi-2";
const week3 = "week-kpi-3";
const day1 = "day-kpi-1";
const day2 = "day-kpi-2";
const day3 = "day-kpi-3";
const squat1 = "ex-kpi-sq-1";
const squat2 = "ex-kpi-sq-2";
const squat3 = "ex-kpi-sq-3";

const rows = buildStatisticsSetRows({
  sets: [
    {
      program_exercise_id: squat1,
      athlete_id: athleteId,
      reps: "1",
      weight: "200",
      rpe: "9",
    },
    {
      program_exercise_id: squat2,
      athlete_id: athleteId,
      reps: "1",
      weight: "190",
      rpe: "8",
    },
    {
      program_exercise_id: squat3,
      athlete_id: athleteId,
      reps: "1",
      weight: "185",
      rpe: "8",
    },
  ],
  exerciseById: {
    [squat1]: {
      id: squat1,
      program_day_id: day1,
      name: "Squat",
      load: "200kg",
      reps: "1",
    },
    [squat2]: {
      id: squat2,
      program_day_id: day2,
      name: "Squat",
      load: "190kg",
      reps: "1",
    },
    [squat3]: {
      id: squat3,
      program_day_id: day3,
      name: "Squat",
      load: "185kg",
      reps: "1",
    },
  },
  dayById: {
    [day1]: { id: day1, program_week_id: week1, day_number: 1 },
    [day2]: { id: day2, program_week_id: week2, day_number: 1 },
    [day3]: { id: day3, program_week_id: week3, day_number: 1 },
  },
  weekById: {
    [week1]: {
      id: week1,
      program_block_id: blockId,
      title: "Week 1",
      week_number: 1,
    },
    [week2]: {
      id: week2,
      program_block_id: blockId,
      title: "Week 2",
      week_number: 2,
    },
    [week3]: {
      id: week3,
      program_block_id: blockId,
      title: "Week 3",
      week_number: 3,
    },
  },
  blockById: {
    [blockId]: {
      id: blockId,
      athlete_id: athleteId,
      title: "Block 1",
      start_date: "2026-01-05",
    },
  },
  referenceMaxes: { squat: null, bench: null, deadlift: null },
});

const series = trimE1rmSeriesToPlottedRange(
  buildWeeklyE1rmSeries(rows, "squat", "weekly_best"),
);
const prIndex = findE1rmPrIndex(series);
assert.equal(prIndex, 0, "early peak is the chart PR");
const chartPr = series[prIndex!]!.value;
assert.equal(chartPr, estimateE1rmFromSet(200, 1, 9));

const kpis = buildOverviewKpis({
  setRows: rows,
  bwRows: [],
  volumeRows: [],
});
const squatKpi = kpis.find((kpi) => kpi.id === "squat");
assert.ok(squatKpi);
assert.equal(
  squatKpi!.value,
  `${chartPr} kg`,
  "KPI e1RM must equal chart PR max, not latest week",
);
assert.notEqual(
  squatKpi!.value,
  `${estimateE1rmFromSet(185, 1, 8)} kg`,
  "KPI must not use latest-week peak",
);

console.log("statistics-kpi-pr.test.ts: ok");
