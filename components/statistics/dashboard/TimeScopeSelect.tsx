"use client";

/**
 * Shared statistics time-range control (desktop classic + mobile Tracking).
 * Kept as a stable import path; implementation lives in StatisticsTimeRangeFilter.
 */
export { default } from "@/components/statistics/dashboard/StatisticsTimeRangeFilter";

export {
  parseStatisticsTimeScopeValue as parseTimeScopeValue,
  statisticsTimeScopeSelectValue as timeScopeSelectValue,
} from "@/lib/statisticsChartFilters";
