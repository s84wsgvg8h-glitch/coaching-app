"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import AppSidebar from "@/components/AppSidebar";
import { useAuth } from "@/components/AuthProvider";
import StatsFilterBar from "@/components/statistics/dashboard/StatsFilterBar";
import { supabase } from "@/lib/supabaseClient";
import {
  loadProgramWeekDetail,
  type AthleteDayCheckin,
  type AthleteExerciseSet,
  type ProgramBlock,
  type ProgramDay,
  type ProgramExercise,
  type ProgramHierarchy,
  type ProgramWeek,
  type ProgramWeekDetail,
} from "@/lib/programData";
import { deferEffectUpdate } from "@/lib/deferEffectUpdate";
import {
  useProgramAthleteDirectory,
  useProgramHierarchyForAthlete,
  useProgramOutlineForAthlete,
} from "@/hooks/useProgramHierarchy";
import { queryKeys } from "@/lib/queryKeys";
import { resolveEffectiveSetWeight } from "@/lib/athleteSetDefaults";
import {
  formatCanonicalSetMetrics,
  intensityPctFromCanonical,
} from "@/lib/canonicalSetRow";
import { persistAthleteSetRow } from "@/lib/offlineLogQueue";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  formatDateRangeLabel,
  getDayDateLabelForProgramDay,
  getWeekEndDateObject,
  getWeekStartDateObject,
} from "@/lib/programWeek/dateFormatting";
import { daySlotKey } from "@/lib/programWeek/applyExerciseAcrossBlock";
import type {
  ProgramBlock as WeekProgramBlock,
  ProgramDay as WeekProgramDay,
  ProgramWeek as WeekProgramWeek,
} from "@/lib/programWeek/types";

type EditableSetField = "reps" | "weight" | "rpe";

type EditableRawSetCellProps = {
  label: string;
  displayValue: string;
  initialEditValue: string;
  canEdit: boolean;
  busy: boolean;
  onCommit: (value: string) => Promise<boolean>;
};

function normalizeEditableSetValue(value: string) {
  return value.replace(/kg/gi, "").trim();
}

function EditableRawSetCell({
  label,
  displayValue,
  initialEditValue,
  canEdit,
  busy,
  onCommit,
}: EditableRawSetCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBlurRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editing]);

  function startEditing() {
    if (!canEdit || busy || saving) return;
    setLocalError("");
    setDraft(initialEditValue);
    setEditing(true);
  }

  function cancelEditing() {
    cancelBlurRef.current = true;
    setEditing(false);
    setDraft("");
    setLocalError("");
  }

  async function commitEditing() {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      return;
    }

    const nextValue = normalizeEditableSetValue(draft);
    const previousValue = normalizeEditableSetValue(initialEditValue);

    if (nextValue === previousValue) {
      setEditing(false);
      setLocalError("");
      return;
    }

    setSaving(true);
    setLocalError("");
    const ok = await onCommit(nextValue);
    setSaving(false);

    if (ok) {
      setEditing(false);
      return;
    }

    setLocalError("Opslaan mislukt");
  }

  if (!canEdit) {
    return <div>{displayValue}</div>;
  }

  if (editing) {
    return (
      <div className="min-w-0">
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          aria-label={`${label} bewerken`}
          value={draft}
          disabled={saving || busy}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            void commitEditing();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              cancelEditing();
            }
          }}
          className="app-focus-ring w-full min-h-[44px] rounded-lg border border-app-accent/50 bg-app-surface px-2 py-1 text-[16px] leading-tight text-app-text disabled:opacity-60 md:min-h-[36px] md:text-[12px]"
        />
        {localError ? (
          <p className="mt-1 text-[10px] font-medium text-red-400">{localError}</p>
        ) : null}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      disabled={busy || saving}
      aria-label={`${label} bewerken`}
      title={`${label} bewerken`}
      className="app-focus-ring -mx-1 flex min-h-[44px] w-full min-w-0 items-center px-1 text-left transition hover:bg-app-surface-hover disabled:opacity-60 md:min-h-0 md:py-0.5"
    >
      <span className="min-w-0 flex-1 break-words">{displayValue}</span>
      {saving || busy ? (
        <span className="sr-only">Opslaan…</span>
      ) : null}
    </button>
  );
}

type AthleteExerciseNote = {
  id?: string;
  program_exercise_id: string;
  athlete_id: string;
  notes: string | null;
};

type RawExerciseRow = {
  exercise: ProgramExercise;
  setRows: AthleteExerciseSet[];
  athleteNote: string;
};

type RawDay = {
  day: ProgramDay;
  checkin: AthleteDayCheckin | null;
  exercises: RawExerciseRow[];
};

type RawWeek = {
  week: ProgramWeek;
  block: ProgramBlock;
  athleteName: string;
  days: RawDay[];
};

type RawBlock = {
  block: ProgramBlock;
  athleteName: string;
  weeks: RawWeek[];
};

type ViewMode = "all" | "week" | "progression";

async function buildRawBlocksFromHierarchy(
  hierarchy: ProgramHierarchy,
  athleteId: string,
): Promise<{ blocks: RawBlock[]; error: string }> {
  const {
    blocks,
    weeks,
    days,
    exercises,
    sets: setRowsData,
    checkins: dayCheckinsData,
    athleteNames: athleteNameById,
  } = hierarchy;

  if (blocks.length === 0) {
    return { blocks: [], error: "" };
  }

  const exerciseIds = exercises.map((exercise) => exercise.id);

  const { data: athleteNotesData, error: athleteNotesError } =
    exerciseIds.length > 0
      ? await supabase
          .from("athlete_exercise_notes")
          .select("*")
          .eq("athlete_id", athleteId)
          .in("program_exercise_id", exerciseIds)
      : { data: [], error: null };

  if (athleteNotesError) {
    return { blocks: [], error: athleteNotesError.message };
  }

  const weeksByBlock: Record<string, ProgramWeek[]> = {};
  const daysByWeek: Record<string, ProgramDay[]> = {};
  const exercisesByDay: Record<string, ProgramExercise[]> = {};
  const setsByExercise: Record<string, AthleteExerciseSet[]> = {};
  const athleteNotesByExercise: Record<string, AthleteExerciseNote[]> = {};
  const dayCheckinsByDay: Record<string, AthleteDayCheckin[]> = {};

  blocks.forEach((block) => {
    weeksByBlock[block.id] = [];
  });

  weeks.forEach((week) => {
    if (!weeksByBlock[week.program_block_id]) weeksByBlock[week.program_block_id] = [];
    weeksByBlock[week.program_block_id].push(week);
    daysByWeek[week.id] = [];
  });

  days.forEach((day) => {
    if (!daysByWeek[day.program_week_id]) daysByWeek[day.program_week_id] = [];
    daysByWeek[day.program_week_id].push(day);
    exercisesByDay[day.id] = [];
    dayCheckinsByDay[day.id] = [];
  });

  exercises.forEach((exercise) => {
    if (!exercisesByDay[exercise.program_day_id]) exercisesByDay[exercise.program_day_id] = [];
    exercisesByDay[exercise.program_day_id].push(exercise);
    setsByExercise[exercise.id] = [];
    athleteNotesByExercise[exercise.id] = [];
  });

  (setRowsData || []).forEach((row: AthleteExerciseSet) => {
    if (!setsByExercise[row.program_exercise_id]) setsByExercise[row.program_exercise_id] = [];
    setsByExercise[row.program_exercise_id].push(row);
  });

  (athleteNotesData || []).forEach((note: AthleteExerciseNote) => {
    if (!athleteNotesByExercise[note.program_exercise_id]) {
      athleteNotesByExercise[note.program_exercise_id] = [];
    }

    athleteNotesByExercise[note.program_exercise_id].push(note);
  });

  (dayCheckinsData || []).forEach((checkin: AthleteDayCheckin) => {
    if (!dayCheckinsByDay[checkin.program_day_id]) {
      dayCheckinsByDay[checkin.program_day_id] = [];
    }

    dayCheckinsByDay[checkin.program_day_id].push(checkin);
  });

  const builtBlocks: RawBlock[] = blocks.map((block) => {
    const athleteName =
      block.athlete_id && athleteNameById[block.athlete_id]
        ? athleteNameById[block.athlete_id]
        : "Geen atleet";

    return {
      block,
      athleteName,
      weeks: (weeksByBlock[block.id] || []).map((week) => ({
        week,
        block,
        athleteName,
        days: (daysByWeek[week.id] || []).map((day) => {
          const dayCheckin =
            (dayCheckinsByDay[day.id] || []).find(
              (checkin) =>
                !block.athlete_id || checkin.athlete_id === block.athlete_id,
            ) || null;

          return {
            day,
            checkin: dayCheckin,
            exercises: (exercisesByDay[day.id] || []).map((exercise) => {
              const notes = athleteNotesByExercise[exercise.id] || [];
              const athleteNoteText = notes
                .filter(
                  (note) =>
                    !block.athlete_id || note.athlete_id === block.athlete_id,
                )
                .map((note) => note.notes || "")
                .filter((note) => note.trim())
                .join(" | ");

              return {
                exercise,
                setRows: (setsByExercise[exercise.id] || []).filter(
                  (setRow) =>
                    !block.athlete_id || setRow.athlete_id === block.athlete_id,
                ),
                athleteNote: athleteNoteText,
              };
            }),
          };
        }),
      })),
    };
  });

  return { blocks: builtBlocks, error: "" };
}

function buildRawWeekFromDetail(detail: ProgramWeekDetail): RawWeek {
  const exercisesByDay: Record<string, ProgramExercise[]> = {};
  const setsByExercise: Record<string, AthleteExerciseSet[]> = {};
  const notesByExercise: Record<string, string[]> = {};

  detail.days.forEach((day) => {
    exercisesByDay[day.id] = [];
  });

  detail.exercises.forEach((exercise) => {
    if (!exercisesByDay[exercise.program_day_id]) {
      exercisesByDay[exercise.program_day_id] = [];
    }
    exercisesByDay[exercise.program_day_id].push(exercise);
    setsByExercise[exercise.id] = [];
    notesByExercise[exercise.id] = [];
  });

  detail.sets.forEach((setRow) => {
    if (!setsByExercise[setRow.program_exercise_id]) {
      setsByExercise[setRow.program_exercise_id] = [];
    }
    setsByExercise[setRow.program_exercise_id].push(setRow);
  });

  detail.athleteNotes.forEach((note) => {
    if (!notesByExercise[note.program_exercise_id]) {
      notesByExercise[note.program_exercise_id] = [];
    }
    if (note.notes?.trim()) {
      notesByExercise[note.program_exercise_id].push(note.notes.trim());
    }
  });

  return {
    week: detail.week,
    block: detail.block,
    athleteName: detail.athleteName,
    days: detail.days.map((day) => {
      const checkin =
        detail.checkins.find(
          (item) =>
            item.program_day_id === day.id &&
            item.athlete_id ===
              (detail.block.athlete_id || item.athlete_id),
        ) || null;

      return {
        day,
        checkin,
        exercises: (exercisesByDay[day.id] || []).map((exercise) => ({
          exercise,
          setRows: setsByExercise[exercise.id] || [],
          athleteNote: (notesByExercise[exercise.id] || []).join(" | "),
        })),
      };
    }),
  };
}

type RawDataViewProps = {
  embeddedInUnifiedPage?: boolean;
  /** Shared selection from /data (`?athlete=`). */
  athleteId?: string;
  onAthleteChange?: (athleteId: string) => void;
};

export default function RawDataView({
  embeddedInUnifiedPage = false,
  athleteId,
  onAthleteChange,
}: RawDataViewProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-app-border bg-app-surface p-6 text-app-muted">
          Data laden...
        </div>
      }
    >
      <RawDataPageContent
        embeddedInUnifiedPage={embeddedInUnifiedPage}
        athleteId={athleteId}
        onAthleteChange={onAthleteChange}
      />
    </Suspense>
  );
}

function RawDataPageContent({
  embeddedInUnifiedPage = false,
  athleteId: controlledAthleteId,
  onAthleteChange,
}: RawDataViewProps) {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { userId: authUserId, role: authRole, loading: authLoading } = useAuth();
  const canEditLoggedSets = isCoachLikeRole(authRole);
  const isAthleteControlled = typeof onAthleteChange === "function";
  const urlAthleteId = searchParams.get("athlete") || "";
  const embeddedAthleteId = isAthleteControlled
    ? controlledAthleteId || ""
    : urlAthleteId;
  const embeddedInChat = searchParams.get("embedded") === "chat";
  const compactShell = embeddedInChat || embeddedInUnifiedPage;

  const [rawBlocks, setRawBlocks] = useState<RawBlock[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [setEditError, setSetEditError] = useState("");
  const [savingSetKey, setSavingSetKey] = useState("");

  const [internalAthleteId, setInternalAthleteId] = useState("");
  const selectedAthleteId = isAthleteControlled
    ? embeddedAthleteId
    : internalAthleteId;

  function setSelectedAthleteId(nextId: string) {
    if (isAthleteControlled) {
      onAthleteChange(nextId);
      return;
    }
    setInternalAthleteId(nextId);
  }

  const [disabledExerciseNames, setDisabledExerciseNames] = useState<string[]>([]);
  const [disabledDayKeys, setDisabledDayKeys] = useState<string[]>([]);
  const [showNotes, setShowNotes] = useState(true);

  const [viewMode, setViewMode] = useState<ViewMode>("all");
  const [leftSelection, setLeftSelection] = useState("");
  const [rightSelection, setRightSelection] = useState("");
  const [selectedProgressionBlockId, setSelectedProgressionBlockId] = useState("");

  const [expandedBlockIds, setExpandedBlockIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedWeekIds, setExpandedWeekIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [weekDetailById, setWeekDetailById] = useState<Record<string, RawWeek>>(
    {},
  );
  const [weekLoadingIds, setWeekLoadingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [weekErrorById, setWeekErrorById] = useState<Record<string, string>>(
    {},
  );

  const directoryQuery = useProgramAthleteDirectory(
    authUserId,
    authRole,
    !authLoading && Boolean(authUserId && authRole),
  );

  const outlineQuery = useProgramOutlineForAthlete(
    authUserId,
    authRole,
    selectedAthleteId,
    !authLoading && Boolean(authUserId && authRole && selectedAthleteId),
  );

  const needsFullHierarchy = viewMode === "week" || viewMode === "progression";

  const hierarchyQuery = useProgramHierarchyForAthlete(
    authUserId,
    authRole,
    selectedAthleteId,
    !authLoading &&
      Boolean(authUserId && authRole && selectedAthleteId) &&
      needsFullHierarchy,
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
    if (isAthleteControlled) return;
    if (!embeddedAthleteId) return;

    deferEffectUpdate(() => {
      setInternalAthleteId(embeddedAthleteId);
    });
  }, [embeddedAthleteId, isAthleteControlled]);

  useEffect(() => {
    if (athleteOptions.length === 0) return;

    // Controlled / URL athlete wins when present and still valid.
    if (embeddedAthleteId) {
      const embeddedStillExists = athleteOptions.some(
        (athlete) => athlete.id === embeddedAthleteId,
      );
      if (embeddedStillExists) {
        if (!isAthleteControlled && selectedAthleteId !== embeddedAthleteId) {
          deferEffectUpdate(() => {
            setInternalAthleteId(embeddedAthleteId);
          });
        }
        return;
      }
    }

    const savedAthleteId =
      typeof window !== "undefined"
        ? window.localStorage.getItem("rawDataSelectedAthleteId") || ""
        : "";

    const savedAthleteStillExists = athleteOptions.some(
      (athlete) => athlete.id === savedAthleteId,
    );

    if (!selectedAthleteId) {
      deferEffectUpdate(() => {
        setSelectedAthleteId(
          savedAthleteStillExists ? savedAthleteId : athleteOptions[0].id,
        );
      });
      return;
    }

    const currentAthleteStillExists = athleteOptions.some(
      (athlete) => athlete.id === selectedAthleteId,
    );

    if (!currentAthleteStillExists) {
      deferEffectUpdate(() => {
        setSelectedAthleteId(athleteOptions[0].id);
      });
    }
  }, [
    athleteOptions,
    embeddedAthleteId,
    selectedAthleteId,
    isAthleteControlled,
    onAthleteChange,
  ]);

  useEffect(() => {
    if (!selectedAthleteId || typeof window === "undefined") return;
    if (embeddedInChat) return;

    window.localStorage.setItem("rawDataSelectedAthleteId", selectedAthleteId);
  }, [selectedAthleteId, embeddedInChat]);

  useEffect(() => {
    deferEffectUpdate(() => {
      setExpandedBlockIds(new Set());
      setExpandedWeekIds(new Set());
      setWeekDetailById({});
      setWeekLoadingIds(new Set());
      setWeekErrorById({});
      setRawBlocks([]);
      setSetEditError("");
      setSavingSetKey("");
    });
  }, [selectedAthleteId]);

  useEffect(() => {
    if (!needsFullHierarchy) return;
    if (!hierarchyQuery.data || !selectedAthleteId) return;
    let cancelled = false;
    setNotesLoading(true);
    void buildRawBlocksFromHierarchy(hierarchyQuery.data, selectedAthleteId).then(
      (built) => {
        if (cancelled) return;
        setRawBlocks(built.blocks);
        setErrorMessage(built.error);
        setNotesLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [hierarchyQuery.data, selectedAthleteId, needsFullHierarchy]);

  useEffect(() => {
    if (outlineQuery.error) {
      const raw =
        outlineQuery.error instanceof Error
          ? outlineQuery.error.message
          : "Kon programmagegevens niet laden";
      setErrorMessage(
        /bad request/i.test(raw)
          ? "Programmagegevens konden niet worden geladen. Probeer opnieuw."
          : raw,
      );
      return;
    }

    if (hierarchyQuery.error && needsFullHierarchy) {
      const raw =
        hierarchyQuery.error instanceof Error
          ? hierarchyQuery.error.message
          : "Kon programmagegevens niet laden";
      setErrorMessage(
        /bad request/i.test(raw)
          ? "Programmagegevens konden niet worden geladen. Probeer opnieuw."
          : raw,
      );
      return;
    }

    if (outlineQuery.data && !outlineQuery.error) {
      setErrorMessage("");
    }
  }, [
    outlineQuery.error,
    outlineQuery.data,
    hierarchyQuery.error,
    needsFullHierarchy,
  ]);

  const outlineBlocks = useMemo(() => {
    const outline = outlineQuery.data;
    if (!outline || !selectedAthleteId) return [];

    return outline.blocks
      .filter((block) => block.athlete_id === selectedAthleteId)
      .map((block) => ({
        block,
        athleteName:
          (block.athlete_id && outline.athleteNames[block.athlete_id]) ||
          "Geen atleet",
        weeks: outline.weeksByBlockId[block.id] || [],
      }));
  }, [outlineQuery.data, selectedAthleteId]);

  const loading =
    authLoading ||
    directoryQuery.isLoading ||
    (Boolean(selectedAthleteId) &&
      outlineQuery.isLoading &&
      !outlineQuery.data);

  const fullHierarchyLoading =
    needsFullHierarchy &&
    Boolean(selectedAthleteId) &&
    ((hierarchyQuery.isLoading && !hierarchyQuery.data) || notesLoading);

  const filteredRawBlocks = useMemo(() => {
    if (!selectedAthleteId) return [];

    return rawBlocks.filter(
      (rawBlock) => rawBlock.block.athlete_id === selectedAthleteId,
    );
  }, [rawBlocks, selectedAthleteId]);

  const allWeeks = useMemo(() => {
    return filteredRawBlocks.flatMap((rawBlock) => rawBlock.weeks);
  }, [filteredRawBlocks]);

  const allDays = useMemo(() => {
    return allWeeks.flatMap((rawWeek) =>
      rawWeek.days.map((rawDay) => ({
        rawDay,
        rawWeek,
      })),
    );
  }, [allWeeks]);

  useEffect(() => {
    deferEffectUpdate(() => {
      setLeftSelection("");
      setRightSelection("");
      setDisabledExerciseNames([]);
      setDisabledDayKeys([]);
      setSelectedProgressionBlockId("");
    });
  }, [selectedAthleteId]);

  useEffect(() => {
    if (viewMode === "week") {
      deferEffectUpdate(() => {
        if (!leftSelection && allWeeks[0]) setLeftSelection(allWeeks[0].week.id);
        if (!rightSelection && allWeeks[1]) setRightSelection(allWeeks[1].week.id);
      });
    }
  }, [viewMode, allWeeks, leftSelection, rightSelection]);

  useEffect(() => {
    deferEffectUpdate(() => {
      setDisabledExerciseNames([]);
      setDisabledDayKeys([]);
    });
  }, [leftSelection, rightSelection, viewMode]);

  useEffect(() => {
    if (viewMode !== "progression") return;
    if (selectedProgressionBlockId) return;
    if (filteredRawBlocks[0]) {
      deferEffectUpdate(() => {
        setSelectedProgressionBlockId(filteredRawBlocks[0].block.id);
      });
    }
  }, [viewMode, filteredRawBlocks, selectedProgressionBlockId]);

  function switchMode(mode: ViewMode) {
    setViewMode(mode);
    setLeftSelection("");
    setRightSelection("");
    setDisabledExerciseNames([]);
    setDisabledDayKeys([]);

    if (mode !== "progression") {
      setSelectedProgressionBlockId("");
    }
  }

  async function ensureWeekDetail(weekId: string, force = false) {
    if (!selectedAthleteId || (!force && weekDetailById[weekId])) return;

    setWeekLoadingIds((current) => {
      const next = new Set(current);
      next.add(weekId);
      return next;
    });
    setWeekErrorById((current) => {
      const next = { ...current };
      delete next[weekId];
      return next;
    });

    try {
      const detail = await queryClient.fetchQuery({
        queryKey: queryKeys.programWeekDetail(selectedAthleteId, weekId),
        queryFn: async () => {
          const { data, error } = await loadProgramWeekDetail({
            weekId,
            athleteId: selectedAthleteId,
          });
          if (error || !data) {
            throw new Error(error || "Weekgegevens laden mislukt.");
          }
          return data;
        },
      });

      setWeekDetailById((current) => ({
        ...current,
        [weekId]: buildRawWeekFromDetail(detail),
      }));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Weekgegevens laden mislukt.";
      setWeekErrorById((current) => ({ ...current, [weekId]: message }));
    } finally {
      setWeekLoadingIds((current) => {
        const next = new Set(current);
        next.delete(weekId);
        return next;
      });
    }
  }

  function toggleBlockExpanded(blockId: string) {
    setExpandedBlockIds((current) => {
      const next = new Set(current);
      if (next.has(blockId)) next.delete(blockId);
      else next.add(blockId);
      return next;
    });
  }

  function toggleWeekExpanded(weekId: string) {
    const willExpand = !expandedWeekIds.has(weekId);
    setExpandedWeekIds((current) => {
      const next = new Set(current);
      if (next.has(weekId)) next.delete(weekId);
      else next.add(weekId);
      return next;
    });
    if (willExpand) {
      void ensureWeekDetail(weekId);
    }
  }

  const expandedWeekIdsRef = useRef(expandedWeekIds);
  expandedWeekIdsRef.current = expandedWeekIds;

  async function softRefreshRawData() {
    if (!authUserId || !selectedAthleteId) return;
    setErrorMessage("");

    const invalidations: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({
        queryKey: queryKeys.programOutline(
          authUserId,
          authRole,
          selectedAthleteId,
        ),
      }),
      queryClient.invalidateQueries({
        queryKey: ["program-week-detail", selectedAthleteId],
      }),
    ];

    if (needsFullHierarchy) {
      invalidations.push(
        queryClient.invalidateQueries({
          queryKey: queryKeys.programHierarchy(
            authUserId,
            authRole,
            selectedAthleteId,
          ),
        }),
      );
    }

    await Promise.all(invalidations);

    const weeksToReload = Array.from(expandedWeekIdsRef.current);
    if (weeksToReload.length > 0) {
      await Promise.all(
        weeksToReload.map((weekId) => ensureWeekDetail(weekId, true)),
      );
    }
  }

  /** Outline/hierarchy refetch via React Query focus; this rehydrates expanded week panels. */
  async function refreshExpandedWeekDetails() {
    if (!selectedAthleteId) return;
    await queryClient.invalidateQueries({
      queryKey: ["program-week-detail", selectedAthleteId],
    });
    const weeksToReload = Array.from(expandedWeekIdsRef.current);
    if (weeksToReload.length === 0) return;
    await Promise.all(
      weeksToReload.map((weekId) => ensureWeekDetail(weekId, true)),
    );
  }

  // Tab/window focus: RQ refetchOnWindowFocus handles outline/hierarchy; sync open weeks.
  useEffect(() => {
    if (!selectedAthleteId) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleWeekRefresh = () => {
      if (document.visibilityState === "hidden") return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void refreshExpandedWeekDetails();
      }, 250);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        scheduleWeekRefresh();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", scheduleWeekRefresh);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", scheduleWeekRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional dependency set
  }, [selectedAthleteId]);

  // Auto-refresh when switching Alle data / compare / progression (skip initial mount).
  const skipNextViewModeRefreshRef = useRef(true);
  useEffect(() => {
    if (skipNextViewModeRefreshRef.current) {
      skipNextViewModeRefreshRef.current = false;
      return;
    }
    void softRefreshRawData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- viewMode is the trigger
  }, [viewMode]);

  function formatDate(date: string | null) {
    if (!date) return "";

    const parsedDate = new Date(`${date}T12:00:00`);
    if (Number.isNaN(parsedDate.getTime())) return "";

    const day = parsedDate.getDate();
    const month = parsedDate.toLocaleDateString("nl-NL", { month: "long" });
    const year = String(parsedDate.getFullYear()).slice(-2);

    return `${day} ${month} '${year}`;
  }

  function toWeekBlock(block: ProgramBlock): WeekProgramBlock {
    return {
      id: block.id,
      title: block.title,
      description: block.description ?? null,
      athlete_id: block.athlete_id,
      start_date: block.start_date,
      macrocycle_id: block.macrocycle_id,
    };
  }

  function toWeekProgramWeek(week: ProgramWeek): WeekProgramWeek {
    return {
      id: week.id,
      title: week.title,
      week_number: week.week_number,
      program_block_id: week.program_block_id,
    };
  }

  function toWeekProgramDay(day: ProgramDay): WeekProgramDay {
    return {
      id: day.id,
      title: day.title,
      day_number: day.day_number,
      program_week_id: day.program_week_id,
      notes: day.notes ?? null,
      warmup: day.warmup ?? null,
      scheduled_date: day.scheduled_date ?? null,
    };
  }

  function getOutlineWeekDateRangeLabel(
    block: ProgramBlock,
    week: ProgramWeek,
    blockWeeks: ProgramWeek[],
  ) {
    const weekBlock = toWeekBlock(block);
    const programWeek = toWeekProgramWeek(week);
    const weeks = blockWeeks.map(toWeekProgramWeek);
    return formatDateRangeLabel(
      getWeekStartDateObject(weekBlock, programWeek, weeks),
      getWeekEndDateObject(weekBlock, programWeek, weeks),
      "",
    );
  }

  function getRawDayDateLabel(rawWeek: RawWeek, rawDay: RawDay) {
    const weekBlock = toWeekBlock(rawWeek.block);
    const programWeek = toWeekProgramWeek(rawWeek.week);
    const weekDays = rawWeek.days.map((item) => toWeekProgramDay(item.day));
    const label = getDayDateLabelForProgramDay(
      weekBlock,
      programWeek,
      toWeekProgramDay(rawDay.day),
      weekDays,
    );
    return label === "Geen datum" ? "" : label;
  }

  function formatWeekCountLabel(weekCount: number) {
    if (weekCount === 1) return "1 week";
    return `${weekCount} weken`;
  }

  function parseNumberValue(value: string | null | undefined) {
    if (!value) return null;

    const cleanValue = value.toString().replace(",", ".").trim();
    const match = cleanValue.match(/-?\d+(\.\d+)?/);

    if (!match) return null;

    const numberValue = Number(match[0]);
    return Number.isFinite(numberValue) ? numberValue : null;
  }

  function formatAverageValue(value: number) {
    const roundedValue = Math.round(value * 10) / 10;

    if (Number.isInteger(roundedValue)) return String(roundedValue);

    return roundedValue.toFixed(1).replace(".", ",");
  }

  function getAverageFromRows(
    rows: AthleteExerciseSet[],
    field: "reps" | "weight" | "rpe",
  ) {
    const values = rows
      .map((row) => parseNumberValue(row[field]))
      .filter((value): value is number => value !== null);

    if (values.length === 0) return "-";

    const average =
      values.reduce((total, value) => total + value, 0) / values.length;

    return formatAverageValue(average);
  }

  function getDisplayReps(exercise: ProgramExercise, rows: AthleteExerciseSet[]) {
    const athleteAverage = getAverageFromRows(rows, "reps");

    if (athleteAverage !== "-") return athleteAverage;

    return (exercise.reps || "").trim() || "-";
  }

  function getDisplayRpe(exercise: ProgramExercise, rows: AthleteExerciseSet[]) {
    const athleteAverage = getAverageFromRows(rows, "rpe");

    if (athleteAverage !== "-") return athleteAverage;

    return (exercise.rpe || "").trim() || "-";
  }

  function getDisplayWeight(exercise: ProgramExercise, rows: AthleteExerciseSet[]) {
    const athleteAverage = getAverageFromRows(rows, "weight");

    if (athleteAverage !== "-") return athleteAverage;

    return resolveEffectiveSetWeight(exercise, null) || "-";
  }

  function getProgramLoad(exercise: ProgramExercise) {
    const load = (exercise.load || "").trim();
    const rpe = (exercise.rpe || "").trim();

    if (load) {
      if (load.toLowerCase().includes("kg")) return load.replace("KG", "kg");
      if (load.includes("%")) return load;
      return `${load}kg`;
    }

    if (rpe) return `RPE ${rpe}`;

    return "-";
  }

  function getExercisePrescription(exercise: ProgramExercise) {
    const sets = (exercise.sets || "").trim();
    const reps = (exercise.reps || "").trim();

    if (sets && reps) return `${sets}x${reps}`;
    if (sets) return sets;
    if (reps) return reps;

    return "-";
  }

  function getRawSetText(rows: AthleteExerciseSet[]) {
    if (rows.length === 0) return "-";

    return rows
      .map((row) => {
        const reps = row.reps?.trim() || "-";
        const weight = row.weight?.trim() || "-";
        const rpe = row.rpe?.trim() || "-";

        return `S${row.set_number}: ${reps}/${weight}kg/RPE${rpe}`;
      })
      .join(" | ");
  }

  function getDayLabel(item: { rawDay: RawDay; rawWeek: RawWeek }) {
    return `${item.rawWeek.block.title} · ${item.rawWeek.week.title} · ${item.rawDay.day.title}`;
  }

  function getWeekLabel(rawWeek: RawWeek) {
    return `${rawWeek.block.title} · ${rawWeek.week.title}`;
  }

  function getSelectedDay(dayId: string) {
    return allDays.find((item) => item.rawDay.day.id === dayId) || null;
  }

  function getSelectedWeek(weekId: string) {
    return allWeeks.find((rawWeek) => rawWeek.week.id === weekId) || null;
  }

  function getSetCount(exercise: ProgramExercise) {
    const rawSets = (exercise.sets || "").trim();
    const match = rawSets.match(/\d+/);

    if (!match) return 1;

    const count = Number(match[0]);

    if (!Number.isFinite(count) || count < 1) return 1;
    if (count > 20) return 20;

    return count;
  }

  function getRowTimestamp(row: AthleteExerciseSet) {
    const value = row.updated_at || row.created_at || "";
    const timestamp = value ? new Date(value).getTime() : 0;
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function getLatestRowsBySetNumber(rows: AthleteExerciseSet[]) {
    const latestRows: Record<number, AthleteExerciseSet> = {};

    rows.forEach((row) => {
      const currentRow = latestRows[row.set_number];

      if (!currentRow || getRowTimestamp(row) >= getRowTimestamp(currentRow)) {
        latestRows[row.set_number] = row;
      }
    });

    return Object.values(latestRows).sort((a, b) => a.set_number - b.set_number);
  }

  function buildDisplaySetRows(row: RawExerciseRow) {
    const enteredRows = getLatestRowsBySetNumber(row.setRows);
    const setCount = Math.max(getSetCount(row.exercise), enteredRows.length, 1);

    return Array.from({ length: setCount }, (_, index) => {
      const setNumber = index + 1;
      const enteredRow = enteredRows.find((item) => item.set_number === setNumber);

      return {
        program_exercise_id: row.exercise.id,
        athlete_id: enteredRow?.athlete_id || "",
        set_number: setNumber,
        reps: enteredRow?.reps || "",
        weight: enteredRow?.weight || "",
        rpe: enteredRow?.rpe || "",
      } as AthleteExerciseSet;
    });
  }

  function getDisplaySetReps(exercise: ProgramExercise, row: AthleteExerciseSet) {
    return row.reps?.trim() || exercise.reps?.trim() || "-";
  }

  function getDisplaySetWeight(exercise: ProgramExercise, row: AthleteExerciseSet) {
    const resolved = resolveEffectiveSetWeight(exercise, row.weight);
    return resolved || "-";
  }

  function getDisplaySetRpe(exercise: ProgramExercise, row: AthleteExerciseSet) {
    return row.rpe?.trim() || exercise.rpe?.trim() || "-";
  }

  function getEditableSetFieldValue(
    exercise: ProgramExercise,
    row: AthleteExerciseSet,
    field: EditableSetField,
  ) {
    const raw = normalizeEditableSetValue(row[field] || "");
    if (raw) return raw;

    if (field === "weight") {
      const display = getDisplaySetWeight(exercise, row);
      if (!display || display === "-" || display.includes("%")) return "";
      return normalizeEditableSetValue(display);
    }

    if (field === "reps") {
      const display = getDisplaySetReps(exercise, row);
      return display === "-" ? "" : display;
    }

    const display = getDisplaySetRpe(exercise, row);
    return display === "-" ? "" : display;
  }

  function patchSetRowsInExercises(
    exercises: RawExerciseRow[],
    nextRow: AthleteExerciseSet,
  ) {
    return exercises.map((exerciseRow) => {
      if (exerciseRow.exercise.id !== nextRow.program_exercise_id) {
        return exerciseRow;
      }

      const remaining = exerciseRow.setRows.filter(
        (setRow) => setRow.set_number !== nextRow.set_number,
      );

      return {
        ...exerciseRow,
        setRows: [...remaining, nextRow],
      };
    });
  }

  function patchSetRowsInRawWeek(week: RawWeek, nextRow: AthleteExerciseSet) {
    return {
      ...week,
      days: week.days.map((day) => ({
        ...day,
        exercises: patchSetRowsInExercises(day.exercises, nextRow),
      })),
    };
  }

  function applyLocalSetUpdate(nextRow: AthleteExerciseSet) {
    setWeekDetailById((current) => {
      const next: Record<string, RawWeek> = {};
      let changed = false;

      for (const [weekId, week] of Object.entries(current)) {
        const patched = patchSetRowsInRawWeek(week, nextRow);
        next[weekId] = patched;
        if (patched !== week) changed = true;
      }

      return changed ? next : current;
    });

    setRawBlocks((current) =>
      current.map((block) => ({
        ...block,
        weeks: block.weeks.map((week) => patchSetRowsInRawWeek(week, nextRow)),
      })),
    );
  }

  async function saveEditableSetField(
    exercise: ProgramExercise,
    setRow: AthleteExerciseSet,
    field: EditableSetField,
    value: string,
  ) {
    if (!canEditLoggedSets || !selectedAthleteId) return false;

    const saveKey = `${exercise.id}:${setRow.set_number}:${field}`;
    const athleteId = setRow.athlete_id || selectedAthleteId;
    const previousRow: AthleteExerciseSet = {
      program_exercise_id: exercise.id,
      athlete_id: athleteId,
      set_number: setRow.set_number,
      reps: setRow.reps || "",
      weight: setRow.weight || "",
      rpe: setRow.rpe || "",
      updated_at: setRow.updated_at || null,
      created_at: setRow.created_at || null,
      id: setRow.id,
    };
    const nextRow: AthleteExerciseSet = {
      ...previousRow,
      reps: field === "reps" ? value : previousRow.reps,
      weight: field === "weight" ? value : previousRow.weight,
      rpe: field === "rpe" ? value : previousRow.rpe,
      updated_at: new Date().toISOString(),
    };

    setSetEditError("");
    setSavingSetKey(saveKey);
    applyLocalSetUpdate(nextRow);

    try {
      const { error, queued } = await persistAthleteSetRow({
        program_exercise_id: nextRow.program_exercise_id,
        athlete_id: nextRow.athlete_id,
        set_number: nextRow.set_number,
        reps: nextRow.reps,
        weight: nextRow.weight,
        rpe: nextRow.rpe,
      });

      if (error && !queued) {
        applyLocalSetUpdate(previousRow);
        setSetEditError(error.message || "Set opslaan mislukt");
        return false;
      }

      void queryClient.invalidateQueries({
        queryKey: ["program-week-detail", selectedAthleteId],
      });

      if (needsFullHierarchy && authUserId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.programHierarchy(
            authUserId,
            authRole,
            selectedAthleteId,
          ),
        });
      }

      return true;
    } catch (error) {
      applyLocalSetUpdate(previousRow);
      setSetEditError(
        error instanceof Error ? error.message : "Set opslaan mislukt",
      );
      return false;
    } finally {
      setSavingSetKey("");
    }
  }

  /** Derived columns share formatCanonicalSetMetrics with Statistics charts. */
  function getCanonicalSetMetrics(
    exercise: ProgramExercise,
    row: AthleteExerciseSet,
  ) {
    return formatCanonicalSetMetrics({
      coachLoad: exercise.load,
      coachReps: exercise.reps,
      exerciseName: exercise.name,
      athleteWeight: row.weight,
      athleteReps: row.reps,
      athleteRpe: row.rpe,
      athleteRowExists: Boolean(row.athlete_id?.trim()),
    });
  }

  function getEstimatedOneRepMaxNumber(
    exercise: ProgramExercise,
    row: AthleteExerciseSet,
  ) {
    return getCanonicalSetMetrics(exercise, row).e1rm;
  }

  function getEstimatedOneRepMax(exercise: ProgramExercise, row: AthleteExerciseSet) {
    const e1rm = getEstimatedOneRepMaxNumber(exercise, row);

    if (e1rm === null) return "-";

    return `${formatAverageValue(e1rm)}kg`;
  }

  function getSetTonnage(exercise: ProgramExercise, row: AthleteExerciseSet) {
    const tonnage = getCanonicalSetMetrics(exercise, row).tonnage;
    if (tonnage === null) return "-";
    return `${formatAverageValue(tonnage)}kg`;
  }

  function getSetIntensity(exercise: ProgramExercise, row: AthleteExerciseSet) {
    const intensity = intensityPctFromCanonical(
      getCanonicalSetMetrics(exercise, row),
    );
    if (intensity === null) return "-";
    return `${formatAverageValue(intensity)}%`;
  }

  function renderExerciseRows(exercises: RawExerciseRow[]) {
    const visibleExercises = filterExercisesForView(exercises);
    const displayRows = visibleExercises.flatMap((row) =>
      buildDisplaySetRows(row).map((setRow) => ({
        rawRow: row,
        setRow,
      })),
    );

    if (displayRows.length === 0) {
      return (
        <div className="bg-app-surface-muted rounded-xl p-3 text-xs text-app-muted">
          Geen oefeningen.
        </div>
      );
    }

    const gridColumns = showNotes
      ? "grid-cols-[1.25fr_0.3fr_0.45fr_0.55fr_0.5fr_0.6fr_1.05fr_1fr_0.7fr_0.75fr]"
      : "grid-cols-[1.35fr_0.35fr_0.5fr_0.6fr_0.55fr_0.65fr]";

    return (
      <div className="table-compact-wrap -mx-1 overflow-x-auto px-1 md:mx-0 md:overflow-visible md:px-0">
        {setEditError ? (
          <div className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300">
            {setEditError}
          </div>
        ) : null}
        <div className="w-full min-w-[560px] overflow-hidden border border-app-border md:min-w-0">
          <div
            className={`grid ${gridColumns} gap-2 border-b border-app-border bg-app-surface-hover px-2 py-1.5 text-[10px] font-semibold uppercase leading-none tracking-wide text-app-subtle`}
          >
            <div>Oefening</div>
            <div>Set</div>
            <div>Reps</div>
            <div>Kg / Load</div>
            <div>RPE</div>
            <div>e1RM</div>
            {showNotes && <div>Athlete notes</div>}
            {showNotes && <div>Coach notes</div>}
            {showNotes && <div>Tonnage</div>}
            {showNotes && (
              <div title="Gewicht t.o.v. set-e1RM (charts gebruiken 1RM-in-effect)">
                Intensiteit
                <span className="mt-0.5 block normal-case tracking-normal text-app-muted">
                  vs set-e1RM
                </span>
              </div>
            )}
          </div>

          <div>
            {displayRows.map(({ rawRow, setRow }) => {
              const { exercise, athleteNote } = rawRow;
              const rowBusyPrefix = `${exercise.id}:${setRow.set_number}:`;
              const rowBusy = savingSetKey.startsWith(rowBusyPrefix);

              return (
                <div
                  key={`${exercise.id}-${setRow.set_number}`}
                  className={`grid ${gridColumns} items-start gap-2 border-b border-app-border px-2 py-1.5 text-[12px] leading-tight text-app-text last:border-b-0 ${
                    rowBusy ? "opacity-70" : ""
                  }`}
                >
                  <div className="font-semibold break-words">
                    {exercise.name || "Oefening"}
                  </div>

                  {/* Each row is one set — show count 1, not set_number index. */}
                  <div className="min-h-[44px] flex items-center md:min-h-0">
                    1
                  </div>
                  <EditableRawSetCell
                    label="Reps"
                    displayValue={getDisplaySetReps(exercise, setRow)}
                    initialEditValue={getEditableSetFieldValue(
                      exercise,
                      setRow,
                      "reps",
                    )}
                    canEdit={canEditLoggedSets}
                    busy={rowBusy}
                    onCommit={(value) =>
                      saveEditableSetField(exercise, setRow, "reps", value)
                    }
                  />
                  <EditableRawSetCell
                    label="Kg / Load"
                    displayValue={getDisplaySetWeight(exercise, setRow)}
                    initialEditValue={getEditableSetFieldValue(
                      exercise,
                      setRow,
                      "weight",
                    )}
                    canEdit={canEditLoggedSets}
                    busy={rowBusy}
                    onCommit={(value) =>
                      saveEditableSetField(exercise, setRow, "weight", value)
                    }
                  />
                  <EditableRawSetCell
                    label="RPE"
                    displayValue={getDisplaySetRpe(exercise, setRow)}
                    initialEditValue={getEditableSetFieldValue(
                      exercise,
                      setRow,
                      "rpe",
                    )}
                    canEdit={canEditLoggedSets}
                    busy={rowBusy}
                    onCommit={(value) =>
                      saveEditableSetField(exercise, setRow, "rpe", value)
                    }
                  />
                  <div className="min-h-[44px] flex items-center md:min-h-0">
                    {getEstimatedOneRepMax(exercise, setRow)}
                  </div>

                  {showNotes && (
                    <div className="text-[11px] leading-tight text-app-text whitespace-pre-wrap">
                      {athleteNote || "-"}
                    </div>
                  )}

                  {showNotes && (
                    <div className="text-[11px] leading-tight text-app-text whitespace-pre-wrap">
                      {exercise.notes?.trim() || "-"}
                    </div>
                  )}

                  {showNotes && (
                    <div className="text-[11px] leading-tight text-app-text font-semibold">
                      {getSetTonnage(exercise, setRow)}
                    </div>
                  )}

                  {showNotes && (
                    <div className="text-[11px] leading-tight text-app-text font-semibold">
                      {getSetIntensity(exercise, setRow)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderDayCard(rawDay: RawDay, rawWeek: RawWeek) {
    if (!dayIsVisible(rawDay)) return null;
    if (filterExercisesForView(rawDay.exercises).length === 0) return null;

    return (
      <div className="bg-app-surface rounded-2xl border border-app-border p-4 w-full">
        <div className="mb-3">
          <p className="text-xs text-app-muted font-semibold">
            {rawWeek.athleteName} · {rawWeek.block.title} · {rawWeek.week.title}
          </p>
          <h3 className="text-[15px] font-semibold tracking-tight text-app-text">{rawDay.day.title}</h3>
        </div>

        {showNotes && rawDay.day.warmup?.trim() && (
          <div className="mb-2 bg-app-accent/10 border border-app-accent/25 rounded-xl p-2">
            <p className="text-[10px] font-semibold tracking-wide text-app-accent uppercase">
              Warmup
            </p>
            <p className="text-xs text-app-text whitespace-pre-wrap">
              {rawDay.day.warmup}
            </p>
          </div>
        )}

        {showNotes && rawDay.day.notes?.trim() && (
          <div className="mb-2 bg-amber-500/10 border border-amber-500/25 rounded-xl p-2">
            <p className="text-[10px] font-semibold tracking-wide text-amber-400 uppercase">
              Dag notes
            </p>
            <p className="text-xs text-app-text whitespace-pre-wrap">
              {rawDay.day.notes}
            </p>
          </div>
        )}

        {renderExerciseRows(rawDay.exercises)}
      </div>
    );
  }

  function renderWeekCard(rawWeek: RawWeek) {
    const visibleDays = rawWeek.days.filter(
      (rawDay) =>
        dayIsVisible(rawDay) &&
        filterExercisesForView(rawDay.exercises).length > 0,
    );

    if (visibleDays.length === 0) {
      return (
        <div className="bg-app-surface rounded-2xl border border-app-border p-4 w-full">
          <div className="mb-4">
            <p className="text-xs text-app-muted font-semibold">
              {rawWeek.block.title}
            </p>
            <h3 className="text-[15px] font-semibold tracking-tight text-app-text">{rawWeek.week.title}</h3>
          </div>

          <div className="bg-app-surface-muted rounded-xl p-3 text-xs text-app-muted">
            Geen dagen met deze oefening(en).
          </div>
        </div>
      );
    }

    return (
      <div className="bg-app-surface rounded-2xl border border-app-border p-4 w-full">
        <div className="mb-4">
          <p className="text-xs text-app-muted font-semibold">
            {rawWeek.athleteName} · {rawWeek.block.title}
            {rawWeek.block.start_date
              ? ` · start ${formatDate(rawWeek.block.start_date)}`
              : ""}
          </p>
          <h3 className="text-[15px] font-semibold tracking-tight text-app-text">{rawWeek.week.title}</h3>
        </div>

        {visibleDays.length === 0 ? (
          <div className="bg-app-surface-muted rounded-xl p-3 text-xs text-app-muted">
            Geen dagen in deze week.
          </div>
        ) : (
          <div className="space-y-4">
            {visibleDays.map((rawDay) => (
              <div key={rawDay.day.id}>
                <h4 className="text-[14px] font-semibold text-app-text mb-2">
                  {rawDay.day.title}
                </h4>

                {renderExerciseRows(rawDay.exercises)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }



  function getProgressionBlock() {
    if (!selectedProgressionBlockId) return filteredRawBlocks[0] || null;

    return (
      filteredRawBlocks.find(
        (rawBlock) => rawBlock.block.id === selectedProgressionBlockId,
      ) || filteredRawBlocks[0] || null
    );
  }

  function normalizeProgressionExerciseName(name: string | null | undefined) {
    return (name || "").trim().toLowerCase();
  }

  function formatProgressionNumber(value: number) {
    const rounded = Math.round(value * 10) / 10;

    if (Number.isInteger(rounded)) return String(rounded);

    return String(rounded).replace(".", ",");
  }

  function parseProgressionNumber(value: string | null | undefined) {
    if (!value || value === "-") return null;

    const cleanValue = value
      .replace("kg", "")
      .replace("KG", "")
      .replace("%", "")
      .replace(",", ".")
      .trim();

    const parsedValue = Number(cleanValue);

    return Number.isFinite(parsedValue) ? parsedValue : null;
  }

  function getCoachRepsNumber(exercise: ProgramExercise) {
    return parseProgressionNumber(exercise.reps);
  }

  function getCoachRpeNumber(exercise: ProgramExercise) {
    return parseProgressionNumber(exercise.rpe);
  }

  function getAverageOrFallback(
    athleteValues: Array<string | null | undefined>,
    fallbackValue: number | null,
  ) {
    const parsedValues = athleteValues
      .map((value) => parseProgressionNumber(value))
      .filter((value): value is number => value !== null);

    if (parsedValues.length > 0) {
      return formatProgressionNumber(
        parsedValues.reduce((total, value) => total + value, 0) /
          parsedValues.length,
      );
    }

    if (fallbackValue !== null) {
      return formatProgressionNumber(fallbackValue);
    }

    return "-";
  }

  function getAverageWeightText(row: RawExerciseRow, setRows: AthleteExerciseSet[]) {
    const athleteWeightValues = setRows
      .map((setRow) => parseProgressionNumber(setRow.weight))
      .filter((value): value is number => value !== null);

    if (athleteWeightValues.length > 0) {
      return formatProgressionNumber(
        athleteWeightValues.reduce((total, value) => total + value, 0) /
          athleteWeightValues.length,
      );
    }

    const resolved = resolveEffectiveSetWeight(row.exercise, null);
    if (!resolved) return "-";

    const coachLoadNumber = parseProgressionNumber(resolved);
    if (coachLoadNumber === null) return resolved.includes("%") ? resolved : "-";

    if (resolved.includes("%")) {
      return `${formatProgressionNumber(coachLoadNumber)}%`;
    }

    return formatProgressionNumber(coachLoadNumber);
  }

  function getProgressionCellText(rows: RawExerciseRow[]) {
    if (rows.length === 0) return "—";

    return rows
      .map((row) => {
        const setRows = buildDisplaySetRows(row);

        const averageWeight = getAverageWeightText(row, setRows);

        const averageReps = getAverageOrFallback(
          setRows.map((setRow) => setRow.reps),
          getCoachRepsNumber(row.exercise),
        );

        const averageRpe = getAverageOrFallback(
          setRows.map((setRow) => setRow.rpe),
          getCoachRpeNumber(row.exercise),
        );

        const weightText =
          averageWeight === "-"
            ? "-"
            : averageWeight.includes("%")
              ? averageWeight
              : `${averageWeight}kg`;

        const repsText = averageReps === "-" ? "-" : averageReps;
        const rpeText = averageRpe === "-" ? "-" : averageRpe;

        return `${weightText} x ${repsText} rpe ${rpeText}`;
      })
      .join("\n");
  }

  function getDayShortName(dayTitle: string | null | undefined, dayNumber: number) {
    const cleanTitle = (dayTitle || "").trim().toLowerCase();

    if (cleanTitle.includes("maandag")) return "ma";
    if (cleanTitle.includes("dinsdag")) return "di";
    if (cleanTitle.includes("woensdag")) return "wo";
    if (cleanTitle.includes("donderdag")) return "do";
    if (cleanTitle.includes("vrijdag")) return "vr";
    if (cleanTitle.includes("zaterdag")) return "za";
    if (cleanTitle.includes("zondag")) return "zo";

    const byNumber = ["ma", "di", "wo", "do", "vr", "za", "zo"];
    return byNumber[Math.max(0, Math.min(dayNumber - 1, 6))] || `d${dayNumber}`;
  }

  function getProgressionExercisePrescription(row: RawExerciseRow) {
    const sets = (row.exercise.sets || "").trim();
    const reps = (row.exercise.reps || "").trim();

    if (sets && reps) return `${sets}x${reps}`;
    if (sets) return sets;
    if (reps) return reps;

    const displaySets = Math.max(getSetCount(row.exercise), row.setRows.length, 1);
    const displayReps = getDisplaySetReps(
      row.exercise,
      buildDisplaySetRows(row)[0],
    );

    if (displayReps && displayReps !== "-") return `${displaySets}x${displayReps}`;

    return `${displaySets}x-`;
  }

  function getProgressionGroupPriority(name: string) {
    const cleanName = name.toLowerCase();

    if (cleanName.includes("squat")) return 1;
    if (cleanName.includes("bench")) return 2;
    if (cleanName.includes("deadlift")) return 3;

    return 4;
  }

  function buildProgressionRows(rawBlock: RawBlock) {
    type ProgressionRow = {
      key: string;
      name: string;
      baseName: string;
      dayShort: string;
      dayNumber: number;
      exerciseNumber: number;
      prescription: string;
      cells: Record<string, RawExerciseRow[]>;
    };

    const rowMap = new Map<string, ProgressionRow>();

    rawBlock.weeks.forEach((rawWeek) => {
      rawWeek.days.forEach((rawDay) => {
        const occurrenceByIdentity = new Map<string, number>();
        const daySlot = daySlotKey(rawDay.day);

        rawDay.exercises.forEach((row, exerciseIndex) => {
          const baseName = row.exercise.name || "Oefening";
          const cleanName = normalizeProgressionExerciseName(baseName);

          if (!cleanName) return;

          const dayShort = getDayShortName(rawDay.day.title, rawDay.day.day_number);
          const exerciseNumber =
            row.exercise.exercise_number || exerciseIndex + 1;
          const prescription = getProgressionExercisePrescription(row);
          const prescriptionKey = prescription.toLowerCase();
          const identity = `name:${cleanName}__${prescriptionKey}`;
          const occurrence = occurrenceByIdentity.get(identity) || 0;
          occurrenceByIdentity.set(identity, occurrence + 1);

          /*
            Align same weekday + name + prescription across weeks by occurrence,
            not absolute exercise_number (order often differs per week).
          */
          const key = [daySlot, identity, String(occurrence)].join("__");

          if (!rowMap.has(key)) {
            rowMap.set(key, {
              key,
              name: `${baseName} ${dayShort} ${prescription}`,
              baseName,
              dayShort,
              dayNumber: rawDay.day.day_number,
              exerciseNumber,
              prescription,
              cells: {},
            });
          }

          const item = rowMap.get(key)!;
          item.exerciseNumber = Math.min(item.exerciseNumber, exerciseNumber);

          if (!item.cells[rawWeek.week.id]) {
            item.cells[rawWeek.week.id] = [];
          }

          item.cells[rawWeek.week.id].push(row);
        });
      });
    });

    return Array.from(rowMap.values()).sort((a, b) => {
      const priorityA = getProgressionGroupPriority(a.baseName);
      const priorityB = getProgressionGroupPriority(b.baseName);

      if (priorityA !== priorityB) return priorityA - priorityB;

      if (priorityA === 4) {
        const nameCompare = a.baseName.localeCompare(b.baseName);
        if (nameCompare !== 0) return nameCompare;
      }

      if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
      if (a.exerciseNumber !== b.exerciseNumber) {
        return a.exerciseNumber - b.exerciseNumber;
      }

      return a.prescription.localeCompare(b.prescription);
    });
  }

  function getProgressionExerciseColorClass(exerciseName: string) {
    const cleanName = exerciseName.toLowerCase();

    if (cleanName.includes("squat")) {
      return "border-l-app-accent";
    }

    if (
      cleanName.includes("benchpress") ||
      cleanName.includes("bench press") ||
      cleanName.includes("bench")
    ) {
      return "border-l-app-accent/60";
    }

    if (cleanName.includes("deadlift")) {
      return "border-l-app-accent/30";
    }

    return "border-l-app-border-strong";
  }

  function renderProgressionView() {
    const rawBlock = getProgressionBlock();

    if (!rawBlock) {
      return (
        <div className="bg-app-surface rounded-2xl border border-app-border p-6 text-app-muted">
          Geen block gevonden voor deze atleet.
        </div>
      );
    }

    const progressionRows = buildProgressionRows(rawBlock);
    const weeks = rawBlock.weeks;
    const compact = embeddedInChat;
    const exerciseColumnWidth = compact ? 88 : 320;
    const weekColumnWidth = compact ? 52 : 240;
    const gridMinWidth = exerciseColumnWidth + weeks.length * weekColumnWidth;

    return (
      <div className={compact ? "space-y-3" : "space-y-5"}>
        <div
          className={`bg-app-surface rounded-2xl border border-app-border ${
            compact ? "p-2.5" : "p-4"
          }`}
        >
          <p
            className={`font-medium tracking-wide text-app-subtle uppercase ${
              compact ? "mb-1.5 text-[10px]" : "mb-2 text-[11px]"
            }`}
          >
            Kies block
          </p>

          <div className={`flex flex-wrap ${compact ? "gap-1.5" : "gap-2"}`}>
            {filteredRawBlocks.map((blockItem) => {
              const active = blockItem.block.id === rawBlock.block.id;

              return (
                <button
                  key={blockItem.block.id}
                  type="button"
                  onClick={() => setSelectedProgressionBlockId(blockItem.block.id)}
                  className={`rounded-full font-semibold border transition app-focus-ring ${
                    compact ? "px-2.5 py-1 text-[11px]" : "min-h-[44px] px-4 py-2 text-sm md:min-h-[36px]"
                  } ${
                    active
                      ? "bg-app-accent text-white border-app-accent"
                      : "bg-app-surface text-app-muted border-app-border hover:bg-app-surface-hover hover:text-app-text"
                  }`}
                >
                  {blockItem.block.title || "Block"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-app-surface rounded-2xl border border-app-border overflow-hidden">
          <div
            className={`border-b border-app-border ${compact ? "p-3" : "p-5"}`}
          >
            <h2
              className={`font-semibold tracking-tight text-app-text ${
                compact ? "text-base" : "text-[18px]"
              }`}
            >
              {rawBlock.block.title || "Block"}
            </h2>

            <p
              className={`text-app-muted ${compact ? "mt-0.5 text-[11px]" : "mt-1 text-sm"}`}
            >
              {rawBlock.athleteName}
              {rawBlock.block.start_date
                ? ` · start ${formatDate(rawBlock.block.start_date)}`
                : ""}
            </p>
          </div>

          {weeks.length === 0 || progressionRows.length === 0 ? (
            <div
              className={`text-app-muted ${compact ? "p-3 text-xs" : "p-5 text-sm"}`}
            >
              Geen progression data gevonden in dit block.
            </div>
          ) : (
            <div
              className={`overflow-auto ${
                compact
                  ? "max-h-[calc(100vh-210px)]"
                  : "max-h-[calc(100vh-320px)]"
              }`}
            >
              <div
                className="grid"
                style={{
                  minWidth: `${gridMinWidth}px`,
                  gridTemplateColumns: `${exerciseColumnWidth}px repeat(${weeks.length}, minmax(${weekColumnWidth}px, 1fr))`,
                }}
              >
                <div
                  className={`sticky top-0 left-0 z-30 bg-app-surface-elevated border-b border-r border-app-border font-semibold tracking-wide text-app-subtle uppercase ${
                    compact
                      ? "px-1 py-1 text-[9px] leading-tight"
                      : "p-3 text-xs"
                  }`}
                >
                  Oefening
                </div>

                {weeks.map((rawWeek) => (
                  <div
                    key={rawWeek.week.id}
                    className={`sticky top-0 z-20 bg-app-surface-elevated border-b border-r border-app-border font-semibold tracking-wide text-app-subtle uppercase ${
                      compact
                        ? "px-1 py-1 text-[9px] leading-tight"
                        : "p-3 text-xs"
                    }`}
                  >
                    {rawWeek.week.title || `Week ${rawWeek.week.week_number}`}
                  </div>
                ))}

                {progressionRows.map((row, rowIndex) => (
                  <div key={row.key} className="contents">
                    <div
                      className={`sticky left-0 z-10 border-r border-b border-app-border border-l-4 ${getProgressionExerciseColorClass(
                        row.baseName,
                      )} font-semibold text-app-text ${
                        compact
                          ? "px-1 py-1 text-[10px] leading-tight"
                          : "p-3 text-sm"
                      } ${rowIndex % 2 === 0 ? "bg-app-surface" : "bg-app-surface-muted"}`}
                    >
                      {row.name}
                    </div>

                    {weeks.map((rawWeek) => {
                      const rows = row.cells[rawWeek.week.id] || [];

                      return (
                        <div
                          key={`${row.key}-${rawWeek.week.id}`}
                          className={`border-r border-b border-app-border leading-tight whitespace-pre-wrap ${
                            compact
                              ? "px-1 py-1 text-[9px]"
                              : "p-3 text-xs"
                          } ${
                            rowIndex % 2 === 0 ? "bg-app-surface" : "bg-app-surface-muted"
                          } ${rows.length === 0 ? "text-app-muted" : "text-app-text"}`}
                        >
                          {getProgressionCellText(rows)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderDayExternals(rawDay: RawDay) {
    const checkin = rawDay.checkin;

    const bw = checkin?.bw?.trim() || "-";
    const recovery =
      checkin?.recovery !== null && checkin?.recovery !== undefined
        ? checkin.recovery
        : "-";
    const fatigue =
      checkin?.fatigue !== null && checkin?.fatigue !== undefined
        ? checkin.fatigue
        : "-";
    const notes = checkin?.notes?.trim() || "-";

    return (
      <div className="mb-2 rounded-lg border border-app-border bg-app-surface-muted px-2 py-1 text-[10px] leading-tight text-app-muted">
        <span className="font-semibold text-app-text">bw:</span> {bw}
        <span className="mx-1 text-app-subtle">|</span>
        <span className="font-semibold text-app-text">herstel:</span> {recovery}
        <span className="mx-1 text-app-subtle">|</span>
        <span className="font-semibold text-app-text">fatigue:</span> {fatigue}
        <span className="mx-1 text-app-subtle">|</span>
        <span className="font-semibold text-app-text">notes:</span> {notes}
      </div>
    );
  }

  function renderExpandedWeekBody(weekId: string) {
    if (weekLoadingIds.has(weekId) && !weekDetailById[weekId]) {
      return (
        <div className="rounded-xl border border-app-border bg-app-surface-muted px-3 py-3 text-sm text-app-muted">
          Week laden...
        </div>
      );
    }

    if (weekErrorById[weekId] && !weekDetailById[weekId]) {
      return (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-3 text-sm text-red-400">
          {weekErrorById[weekId]}
          <button
            type="button"
            onClick={() => void ensureWeekDetail(weekId, true)}
            className="ml-2 inline-flex min-h-[44px] items-center rounded-lg border border-red-500/40 px-3 text-xs font-semibold text-red-300 app-focus-ring md:min-h-[32px]"
          >
            Opnieuw
          </button>
        </div>
      );
    }

    const rawWeek = weekDetailById[weekId];
    if (!rawWeek) {
      return (
        <div className="rounded-xl border border-app-border bg-app-surface-muted px-3 py-3 text-sm text-app-muted">
          Week laden...
        </div>
      );
    }

    if (rawWeek.days.length === 0) {
      return (
        <div className="rounded-xl bg-app-surface-muted p-4 text-sm text-app-muted">
          Geen dagen in deze week.
        </div>
      );
    }

    return (
      <div className="space-y-6">
        {rawWeek.days.map((rawDay) => {
          const dayDateLabel = getRawDayDateLabel(rawWeek, rawDay);

          return (
          <div key={rawDay.day.id}>
            <h4 className="mb-2 text-[14px] font-semibold text-app-text">
              {rawDay.day.title || "Dag"}
              {dayDateLabel ? (
                <span className="ml-2 font-medium text-app-muted">
                  · {dayDateLabel}
                </span>
              ) : null}
            </h4>

            {renderDayExternals(rawDay)}

            {showNotes && rawDay.day.warmup?.trim() && (
              <div className="mb-2 rounded-xl border border-app-accent/25 bg-app-accent/10 p-2">
                <p className="text-[10px] font-semibold tracking-wide text-app-accent uppercase">
                  Warmup
                </p>
                <p className="whitespace-pre-wrap text-xs text-app-text">
                  {rawDay.day.warmup}
                </p>
              </div>
            )}

            {showNotes && rawDay.day.notes?.trim() && (
              <div className="mb-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-2">
                <p className="text-[10px] font-semibold tracking-wide text-amber-400 uppercase">
                  Dag notes
                </p>
                <p className="whitespace-pre-wrap text-xs text-app-text">
                  {rawDay.day.notes}
                </p>
              </div>
            )}

            {renderExerciseRows(rawDay.exercises)}
          </div>
          );
        })}
      </div>
    );
  }

  function renderAllData() {
    if (outlineBlocks.length === 0) {
      return (
        <div className="rounded-2xl border border-app-border bg-app-surface p-6 text-app-muted">
          Geen raw data gevonden.
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {outlineBlocks.map((outlineBlock) => {
          const blockId = outlineBlock.block.id;
          const blockExpanded = expandedBlockIds.has(blockId);
          const weekCount = outlineBlock.weeks.length;

          return (
            <div
              key={blockId}
              className="overflow-hidden rounded-2xl border border-app-border bg-app-surface"
            >
              <button
                type="button"
                onClick={() => toggleBlockExpanded(blockId)}
                aria-expanded={blockExpanded}
                className="flex min-h-[44px] w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-app-surface-hover app-focus-ring md:px-5"
              >
                <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-surface-muted text-app-muted md:h-9 md:w-9">
                  {blockExpanded ? (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-semibold tracking-tight text-app-text">
                    {outlineBlock.block.title || "Block"}
                  </span>
                  <span className="mt-0.5 block text-sm text-app-muted">
                    {outlineBlock.athleteName}
                    {outlineBlock.block.start_date
                      ? ` · start ${formatDate(outlineBlock.block.start_date)}`
                      : ""}
                    {` · ${formatWeekCountLabel(weekCount)}`}
                  </span>
                </span>
              </button>

              {blockExpanded ? (
                <div className="border-t border-app-border px-3 pb-3 pt-2 md:px-4">
                  {weekCount === 0 ? (
                    <div className="rounded-xl bg-app-surface-muted p-4 text-sm text-app-muted">
                      Geen weken in dit block.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {outlineBlock.weeks.map((week) => {
                        const weekExpanded = expandedWeekIds.has(week.id);
                        const weekDateRange = getOutlineWeekDateRangeLabel(
                          outlineBlock.block,
                          week,
                          outlineBlock.weeks,
                        );

                        return (
                          <div
                            key={week.id}
                            className="overflow-hidden rounded-xl border border-app-border bg-app-surface-muted/40"
                          >
                            <button
                              type="button"
                              onClick={() => toggleWeekExpanded(week.id)}
                              aria-expanded={weekExpanded}
                              className="flex min-h-[44px] w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-app-surface-hover app-focus-ring"
                            >
                              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-surface text-app-muted md:h-8 md:w-8">
                                {weekExpanded ? (
                                  <ChevronDown className="h-4 w-4" aria-hidden />
                                ) : (
                                  <ChevronRight className="h-4 w-4" aria-hidden />
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[15px] font-semibold tracking-tight text-app-text">
                                  {week.title || `Week ${week.week_number}`}
                                </span>
                                {weekDateRange ? (
                                  <span className="mt-0.5 block text-xs text-app-muted">
                                    {weekDateRange}
                                  </span>
                                ) : null}
                              </span>
                              {weekLoadingIds.has(week.id) ? (
                                <span className="shrink-0 text-xs text-app-muted">
                                  Laden…
                                </span>
                              ) : null}
                            </button>

                            {weekExpanded ? (
                              <div className="border-t border-app-border bg-app-surface px-3 py-3 md:px-4">
                                {renderExpandedWeekBody(week.id)}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }



  function normalizeExerciseName(name: string | null | undefined) {
    return (name || "").trim().toLowerCase();
  }

  function getComparableExercises() {
    if (viewMode === "all" || viewMode === "progression") return [];

    const leftExercises =
      selectedLeftWeek?.days.flatMap((rawDay) => rawDay.exercises) || [];

    const rightExercises =
      selectedRightWeek?.days.flatMap((rawDay) => rawDay.exercises) || [];

    const names = [...leftExercises, ...rightExercises]
      .map((row) => row.exercise.name || "")
      .filter((name) => name.trim());

    return Array.from(new Set(names.map((name) => name.trim()))).sort((a, b) => {
      const getExercisePriority = (name: string) => {
        const cleanName = name.toLowerCase();

        if (cleanName.includes("squat")) return 1;
        if (cleanName.includes("bench")) return 2;
        if (cleanName.includes("deadlift")) return 3;

        return 4;
      };

      const priorityA = getExercisePriority(a);
      const priorityB = getExercisePriority(b);

      if (priorityA !== priorityB) return priorityA - priorityB;

      return a.localeCompare(b);
    });
  }

  function getDayKey(rawDay: RawDay) {
    const cleanTitle = (rawDay.day.title || "").trim().toLowerCase();
    return cleanTitle || `day-${rawDay.day.day_number}`;
  }

  function getComparableDays() {
    if (viewMode === "all" || viewMode === "progression") return [];

    const leftDays = selectedLeftWeek?.days || [];
    const rightDays = selectedRightWeek?.days || [];

    const dayMap = new Map<string, string>();

    [...leftDays, ...rightDays].forEach((rawDay) => {
      dayMap.set(getDayKey(rawDay), rawDay.day.title || `Dag ${rawDay.day.day_number}`);
    });

    return Array.from(dayMap.entries())
      .map(([key, title]) => ({ key, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  function dayIsVisible(rawDay: RawDay) {
    if (viewMode === "all" || viewMode === "progression") return true;
    return !disabledDayKeys.includes(getDayKey(rawDay));
  }

  function exerciseIsVisible(exercise: ProgramExercise) {
    if (viewMode === "all" || viewMode === "progression") return true;

    return !disabledExerciseNames
      .map((name) => normalizeExerciseName(name))
      .includes(normalizeExerciseName(exercise.name));
  }

  function filterExercisesForView(exercises: RawExerciseRow[]) {
    return exercises.filter((row) => exerciseIsVisible(row.exercise));
  }

  function toggleExerciseFilter(name: string) {
    setDisabledExerciseNames((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  }

  function selectAllComparableExercises() {
    setDisabledExerciseNames([]);
  }

  function hideAllComparableExercises() {
    setDisabledExerciseNames(getComparableExercises());
  }

  function toggleDayFilter(dayKey: string) {
    setDisabledDayKeys((current) =>
      current.includes(dayKey)
        ? current.filter((item) => item !== dayKey)
        : [...current, dayKey],
    );
  }

  function selectAllComparableDays() {
    setDisabledDayKeys([]);
  }

  function hideAllComparableDays() {
    setDisabledDayKeys(getComparableDays().map((day) => day.key));
  }

  function renderDayFilterButtons() {
    if (viewMode === "all" || viewMode === "progression") return null;

    const days = getComparableDays();

    if (days.length === 0) return null;

    return (
      <div className="mt-4 border-t border-app-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <p className="text-[11px] font-medium tracking-wide text-app-subtle uppercase">
            Dagen filteren
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={selectAllComparableDays}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border bg-app-surface px-3 py-1 text-[11px] font-semibold text-app-muted transition hover:bg-app-surface-hover hover:text-app-text app-focus-ring md:min-h-[32px]"
            >
              Alles aan
            </button>

            <button
              type="button"
              onClick={hideAllComparableDays}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border bg-app-surface px-3 py-1 text-[11px] font-semibold text-app-muted transition hover:bg-app-surface-hover hover:text-app-text app-focus-ring md:min-h-[32px]"
            >
              Alles uit
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {days.map((day) => {
            const active = !disabledDayKeys.includes(day.key);

            return (
              <button
                key={day.key}
                type="button"
                onClick={() => toggleDayFilter(day.key)}
                className={`min-h-[44px] px-3 py-1.5 rounded-full text-xs font-semibold border transition app-focus-ring md:min-h-[32px] ${
                  active
                    ? "bg-app-accent text-white border-app-accent"
                    : "bg-app-surface text-app-muted border-app-border hover:bg-app-surface-hover hover:text-app-text"
                }`}
              >
                {day.title}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderExerciseFilterButtons() {
    if (viewMode === "all" || viewMode === "progression") return null;

    const exerciseNames = getComparableExercises();

    if (exerciseNames.length === 0) return null;

    return (
      <div className="mt-4 border-t border-app-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <p className="text-[11px] font-medium tracking-wide text-app-subtle uppercase">
            Oefeningen filteren
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={selectAllComparableExercises}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border bg-app-surface px-3 py-1 text-[11px] font-semibold text-app-muted transition hover:bg-app-surface-hover hover:text-app-text app-focus-ring md:min-h-[32px]"
            >
              Alles aan
            </button>

            <button
              type="button"
              onClick={hideAllComparableExercises}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border bg-app-surface px-3 py-1 text-[11px] font-semibold text-app-muted transition hover:bg-app-surface-hover hover:text-app-text app-focus-ring md:min-h-[32px]"
            >
              Alles uit
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {exerciseNames.map((name) => {
            const active = !disabledExerciseNames.includes(name);

            return (
              <button
                key={name}
                type="button"
                onClick={() => toggleExerciseFilter(name)}
                className={`min-h-[44px] px-3 py-1.5 rounded-full text-xs font-semibold border transition app-focus-ring md:min-h-[32px] ${
                  active
                    ? "bg-app-accent text-white border-app-accent"
                    : "bg-app-surface text-app-muted border-app-border hover:bg-app-surface-hover hover:text-app-text"
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function getPickerItems() {
    return allWeeks;
  }

  function getPickerItemId(item: RawWeek) {
    return item.week.id;
  }

  function getPickerItemLabel(item: RawWeek) {
    return getWeekLabel(item);
  }

  function renderPickerSide(side: "left" | "right") {
    if (viewMode === "all" || viewMode === "progression") return null;

    const selectedValue = side === "left" ? leftSelection : rightSelection;
    const setSelectedValue = side === "left" ? setLeftSelection : setRightSelection;

    return (
      <div className="w-full min-w-0 sm:min-w-[280px] sm:flex-1">
        <p className="text-[11px] font-medium tracking-wide text-app-subtle uppercase mb-2">
          {side === "left" ? "Links" : "Rechts"}
        </p>

        <div className="max-h-[92px] overflow-y-auto rounded-xl border border-app-border bg-app-surface-muted p-2 grid grid-cols-1 gap-1">
          {getPickerItems().map((item: RawWeek) => {
            const id = getPickerItemId(item);
            const active = selectedValue === id;

            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedValue(id)}
                className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition app-focus-ring ${
                  active
                    ? "bg-app-accent text-white"
                    : "bg-app-surface text-app-text hover:bg-app-surface-hover"
                }`}
              >
                {getPickerItemLabel(item)}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  async function downloadCsv() {
    if (!authUserId || !selectedAthleteId) return;

    let blocksForExport = filteredRawBlocks;

    if (blocksForExport.length === 0 || viewMode === "all") {
      try {
        const hierarchy = await queryClient.fetchQuery({
          queryKey: queryKeys.programHierarchy(
            authUserId,
            authRole,
            selectedAthleteId,
          ),
          queryFn: async () => {
            const { loadProgramHierarchy } = await import("@/lib/programData");
            const { data, error } = await loadProgramHierarchy({
              userId: authUserId,
              role: authRole,
              athleteId: selectedAthleteId,
            });
            if (error || !data) {
              throw new Error(error || "Export laden mislukt.");
            }
            return data;
          },
        });

        const built = await buildRawBlocksFromHierarchy(
          hierarchy,
          selectedAthleteId,
        );
        if (built.error) {
          setErrorMessage(built.error);
          return;
        }
        blocksForExport = built.blocks.filter(
          (rawBlock) => rawBlock.block.athlete_id === selectedAthleteId,
        );
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Export laden mislukt.",
        );
        return;
      }
    }

    const lines = ["block,week,day,exercise,set,reps,weight,rpe,bw,recovery,fatigue"];

    for (const rawBlock of blocksForExport) {
      for (const rawWeek of rawBlock.weeks) {
        for (const rawDay of rawWeek.days) {
          for (const row of rawDay.exercises) {
            const setRows =
              row.setRows.length > 0
                ? row.setRows
                : [{ set_number: 1, reps: "", weight: "", rpe: "" }];

            for (const setRow of setRows) {
              lines.push(
                [
                  rawBlock.block.title,
                  rawWeek.week.title,
                  rawDay.day.title,
                  row.exercise.name,
                  setRow.set_number,
                  setRow.reps || "",
                  setRow.weight || "",
                  setRow.rpe || "",
                  rawDay.checkin?.bw || "",
                  rawDay.checkin?.recovery ?? "",
                  rawDay.checkin?.fatigue ?? "",
                ]
                  .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
                  .join(","),
              );
            }
          }
        }
      }
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ruwe-data-export.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const selectedLeftWeek = viewMode === "week" ? getSelectedWeek(leftSelection) : null;
  const selectedRightWeek = viewMode === "week" ? getSelectedWeek(rightSelection) : null;

  return (
    <div
      className={
        compactShell ? "min-h-full min-w-0" : "min-h-[100dvh] min-w-0 bg-app-bg"
      }
    >
      <section
        className={
          compactShell
            ? embeddedInChat
              ? "min-w-0 flex-1 p-3 pb-4"
              : "min-w-0 flex-1 pb-4"
            : "min-w-0 flex-1 p-4 pb-24 md:p-6"
        }
      >
          {!embeddedInUnifiedPage ? (
            <div
              className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4 ${
                compactShell ? "mb-3" : "mb-6"
              }`}
            >
              <div className="min-w-0">
                <h1
                  className={`font-semibold tracking-tight text-app-text ${
                    compactShell ? "text-lg" : "text-[20px] md:text-[24px]"
                  }`}
                >
                  Raw Data
                </h1>
                {!compactShell && (
                  <p className="mt-1 text-[13px] text-app-muted">
                    Bekijk alle data, vergelijk weken of bekijk progression per
                    block.
                  </p>
                )}
              </div>

              {!compactShell && (
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
                  <button
                    type="button"
                    onClick={() => void downloadCsv()}
                    className="app-btn-secondary min-h-[44px] text-sm"
                  >
                    Export CSV
                  </button>
                  <div className="w-full min-w-0 sm:min-w-[280px]">
                    <p className="mb-1 text-[11px] font-medium tracking-wide text-app-subtle uppercase">
                      Atleet
                    </p>

                    <select
                      value={selectedAthleteId}
                      onChange={(e) => setSelectedAthleteId(e.target.value)}
                      className="app-focus-ring min-h-[44px] w-full rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-app-text outline-none"
                    >
                      {!selectedAthleteId && (
                        <option value="">Kies atleet</option>
                      )}
                      {athleteOptions.map((athlete) => (
                        <option key={athlete.id} value={athlete.id}>
                          {athlete.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Same topbar athlete select as Overzicht — shared via ?athlete=. */
            <StatsFilterBar
              athleteOnly
              athleteOptions={athleteOptions}
              selectedAthleteId={selectedAthleteId}
              onAthleteChange={setSelectedAthleteId}
            />
          )}

          {loading && (
            <div className="bg-app-surface rounded-2xl border border-app-border p-6 text-app-muted">
              Data laden...
            </div>
          )}

          {!loading && errorMessage && (
            <div className="bg-red-500/15 border border-red-500/30 text-red-400 rounded-2xl p-5">
              {errorMessage}
            </div>
          )}

          {!loading &&
            !errorMessage &&
            outlineBlocks.length === 0 &&
            Boolean(selectedAthleteId) && (
            <div className="bg-app-surface rounded-2xl border border-app-border p-6 text-app-muted">
              Geen raw data gevonden.
            </div>
          )}

          {!loading && !errorMessage && outlineBlocks.length > 0
            ? renderAllData()
            : null}
        </section>
      {!compactShell && <AppSidebar />}
    </div>
  );
}
