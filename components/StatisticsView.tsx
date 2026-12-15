"use client";

import { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { PageContainer } from "@/components/ui/design-system";
import { loadAthleteCurrentMaxes } from "@/lib/athleteCurrentMaxes";
import {
  aggregateWeeklySbdVolumeFromSetRows,
  buildStatisticsBwRows,
  buildStatisticsFatigueRows,
  buildStatisticsRecoveryRows,
  buildStatisticsSetRows,
  type StatisticsBwRow,
  type StatisticsFatigueRow,
  type StatisticsPrescriptionInput,
  type StatisticsRecoveryRow,
  type StatisticsSetRow,
} from "@/lib/statisticsChartData";
import type { SbdLift } from "@/lib/chatVolumeData";
import {
  type StatisticsPeriodFilter,
} from "@/lib/statisticsChartFilters";
import {
  loadStatisticsOverviewPrefs,
  saveStatisticsOverviewPrefs,
} from "@/lib/statisticsChartPreferences";
import StatisticsOverviewDashboard from "@/components/statistics/StatisticsOverviewDashboard";
import StatsFilterBar from "@/components/statistics/dashboard/StatsFilterBar";
import { deferEffectUpdate } from "@/lib/deferEffectUpdate";
import {
  useProgramAthleteDirectory,
  useProgramHierarchyForAthlete,
} from "@/hooks/useProgramHierarchy";
import type {
  AthleteDayCheckin,
  AthleteExerciseSet,
} from "@/lib/programData";

const EMPTY_MAXES: Record<SbdLift, number | null> = {
  squat: null,
  bench: null,
  deadlift: null,
};

type StatisticsViewProps = {
  embedded?: boolean;
  /** Shared selection from /data (`?athlete=`). */
  athleteId?: string;
  onAthleteChange?: (athleteId: string) => void;
};

export default function StatisticsView({
  embedded = false,
  athleteId: controlledAthleteId,
  onAthleteChange,
}: StatisticsViewProps) {
  const { userId: authUserId, role: authRole, loading: authLoading } = useAuth();
  const [errorMessage, setErrorMessage] = useState("");
  const [internalAthleteId, setInternalAthleteId] = useState("");
  const isAthleteControlled = typeof onAthleteChange === "function";
  const selectedAthleteId = isAthleteControlled
    ? controlledAthleteId || ""
    : internalAthleteId;

  function setSelectedAthleteId(nextId: string) {
    if (isAthleteControlled) {
      onAthleteChange(nextId);
      return;
    }
    setInternalAthleteId(nextId);
  }

  const [period, setPeriod] = useState<StatisticsPeriodFilter>(() =>
    loadStatisticsOverviewPrefs(authUserId).period,
  );

  useEffect(() => {
    if (!authUserId) return;
    setPeriod(loadStatisticsOverviewPrefs(authUserId).period);
  }, [authUserId]);

  useEffect(() => {
    if (!authUserId) return;
    const prefs = loadStatisticsOverviewPrefs(authUserId);
    saveStatisticsOverviewPrefs(authUserId, { ...prefs, period });
  }, [authUserId, period]);
  const [referenceMaxes, setReferenceMaxes] =
    useState<Record<SbdLift, number | null>>(EMPTY_MAXES);

  const directoryQuery = useProgramAthleteDirectory(
    authUserId,
    authRole,
    !authLoading && Boolean(authUserId && authRole),
  );

  const hierarchyQuery = useProgramHierarchyForAthlete(
    authUserId,
    authRole,
    selectedAthleteId,
    !authLoading && Boolean(authUserId && authRole && selectedAthleteId),
  );

  useEffect(() => {
    if (authLoading) return;
    if (!authUserId) {
      window.location.href = "/login";
    }
  }, [authLoading, authUserId]);

  const athleteOptions = useMemo(
    () =>
      (directoryQuery.data || []).map((athlete) => ({
        id: athlete.id,
        name: athlete.name,
      })),
    [directoryQuery.data],
  );

  useEffect(() => {
    if (athleteOptions.length === 0) return;

    if (selectedAthleteId) {
      const stillExists = athleteOptions.some(
        (athlete) => athlete.id === selectedAthleteId,
      );
      if (stillExists) return;
    }

    deferEffectUpdate(() => {
      setSelectedAthleteId(athleteOptions[0].id);
    });
  }, [athleteOptions, selectedAthleteId, isAthleteControlled, onAthleteChange]);

  useEffect(() => {
    if (!selectedAthleteId) return;

    void loadAthleteCurrentMaxes(selectedAthleteId).then((maxes) => {
      setReferenceMaxes({
        squat: maxes.current_max_squat,
        bench: maxes.current_max_bench,
        deadlift: maxes.current_max_deadlift,
      });
    });
  }, [selectedAthleteId]);

  useEffect(() => {
    if (hierarchyQuery.error) {
      const raw =
        hierarchyQuery.error instanceof Error
          ? hierarchyQuery.error.message
          : "Data laden mislukt.";
      const friendly =
        /bad request/i.test(raw)
          ? "Programmagegevens konden niet worden geladen. Probeer opnieuw."
          : raw;
      setErrorMessage(friendly);
      return;
    }
    if (hierarchyQuery.data) {
      setErrorMessage("");
    }
  }, [hierarchyQuery.data, hierarchyQuery.error]);

  const prescriptionInput = useMemo<StatisticsPrescriptionInput | null>(() => {
    const hierarchy = hierarchyQuery.data;
    if (!hierarchy || !selectedAthleteId) return null;
    return {
      athleteId: selectedAthleteId,
      exerciseById: hierarchy.exerciseById,
      dayById: hierarchy.dayById,
      weekById: hierarchy.weekById,
      blockById: hierarchy.blockById,
    };
  }, [hierarchyQuery.data, selectedAthleteId]);

  const setRows = useMemo<StatisticsSetRow[]>(() => {
    const hierarchy = hierarchyQuery.data;
    if (!hierarchy) return [];
    return buildStatisticsSetRows({
      sets: hierarchy.sets as AthleteExerciseSet[],
      exerciseById: hierarchy.exerciseById,
      dayById: hierarchy.dayById,
      weekById: hierarchy.weekById,
      blockById: hierarchy.blockById,
      referenceMaxes: EMPTY_MAXES,
    });
  }, [hierarchyQuery.data]);

  const bwRows = useMemo<StatisticsBwRow[]>(() => {
    const hierarchy = hierarchyQuery.data;
    if (!hierarchy) return [];
    return buildStatisticsBwRows({
      checkins: hierarchy.checkins as AthleteDayCheckin[],
      dayById: hierarchy.dayById,
      weekById: hierarchy.weekById,
      blockById: hierarchy.blockById,
    });
  }, [hierarchyQuery.data]);

  const fatigueRows = useMemo<StatisticsFatigueRow[]>(() => {
    const hierarchy = hierarchyQuery.data;
    if (!hierarchy) return [];
    return buildStatisticsFatigueRows({
      checkins: hierarchy.checkins as AthleteDayCheckin[],
      dayById: hierarchy.dayById,
      weekById: hierarchy.weekById,
      blockById: hierarchy.blockById,
    });
  }, [hierarchyQuery.data]);

  const recoveryRows = useMemo<StatisticsRecoveryRow[]>(() => {
    const hierarchy = hierarchyQuery.data;
    if (!hierarchy) return [];
    return buildStatisticsRecoveryRows({
      checkins: hierarchy.checkins as AthleteDayCheckin[],
      dayById: hierarchy.dayById,
      weekById: hierarchy.weekById,
      blockById: hierarchy.blockById,
    });
  }, [hierarchyQuery.data]);

  // Intensity already applied as 1RM-in-effect inside buildStatisticsSetRows —
  // do not overwrite with profile maxes / Epley.
  const athleteSetRows = useMemo(
    () => setRows.filter((row) => row.athleteId === selectedAthleteId),
    [setRows, selectedAthleteId],
  );

  /** Same canonical set rows → weekly volume (no parallel DB loader). */
  const volumeRows = useMemo(
    () => aggregateWeeklySbdVolumeFromSetRows(athleteSetRows),
    [athleteSetRows],
  );

  const athleteBwRows = useMemo(
    () => bwRows.filter((row) => row.athleteId === selectedAthleteId),
    [bwRows, selectedAthleteId],
  );

  const athleteFatigueRows = useMemo(
    () => fatigueRows.filter((row) => row.athleteId === selectedAthleteId),
    [fatigueRows, selectedAthleteId],
  );

  const athleteRecoveryRows = useMemo(
    () => recoveryRows.filter((row) => row.athleteId === selectedAthleteId),
    [recoveryRows, selectedAthleteId],
  );

  const loading =
    authLoading ||
    directoryQuery.isLoading ||
    (Boolean(selectedAthleteId) && hierarchyQuery.isLoading && !hierarchyQuery.data);

  const athletePicker = (
    <StatsFilterBar
      athleteOnly
      athleteOptions={athleteOptions}
      selectedAthleteId={selectedAthleteId}
      onAthleteChange={setSelectedAthleteId}
    />
  );

  const content = (
    <>
      {athletePicker}

      {loading ? (
        <div className="flex min-h-[50vh] items-center justify-center">
          <div
            className="h-8 w-8 animate-spin rounded-full border-2 border-app-accent border-t-transparent"
            role="status"
            aria-label="Statistieken laden"
          />
        </div>
      ) : errorMessage ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-red-400">
          {errorMessage}
        </div>
      ) : (
          <StatisticsOverviewDashboard
            setRows={athleteSetRows}
            bwRows={athleteBwRows}
            volumeRows={volumeRows}
            fatigueRows={athleteFatigueRows}
            recoveryRows={athleteRecoveryRows}
            referenceMaxes={referenceMaxes}
            prescriptionInput={prescriptionInput}
            viewerId={authUserId}
            period={period}
            onPeriodChange={setPeriod}
          />
      )}
    </>
  );

  if (embedded) {
    return content;
  }

  return (
    <AppShell>
      <PageContainer size="full">{content}</PageContainer>
    </AppShell>
  );
}
