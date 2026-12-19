import { supabase } from "@/lib/supabaseClient";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  fetchAllByAthleteId,
  fetchAllByInFilter,
} from "@/lib/supabaseChunkedQuery";

export type ProgramBlock = {
  id: string;
  title: string;
  description?: string | null;
  athlete_id: string | null;
  start_date: string | null;
  macrocycle_id?: string | null;
};

export type ProgramWeek = {
  id: string;
  title: string;
  week_number: number;
  program_block_id: string;
};

export type ProgramDay = {
  id: string;
  title: string;
  day_number: number;
  program_week_id: string;
  notes?: string | null;
  warmup?: string | null;
  scheduled_date?: string | null;
};

export type ProgramExercise = {
  id: string;
  program_day_id: string;
  name: string;
  sets: string | null;
  reps: string | null;
  load: string | null;
  rpe: string | null;
  notes?: string | null;
  exercise_number: number | null;
  priority?: string | null;
  exercise_library_id?: string | null;
};

export type AthleteExerciseSet = {
  id?: string;
  program_exercise_id: string;
  athlete_id: string;
  set_number: number;
  reps: string | null;
  weight: string | null;
  rpe: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type AthleteDayCheckin = {
  id?: string;
  program_day_id: string;
  athlete_id: string;
  bw: string | null;
  recovery: number | null;
  fatigue: number | null;
  notes?: string | null;
};

export type ProgramHierarchy = {
  blocks: ProgramBlock[];
  weeks: ProgramWeek[];
  days: ProgramDay[];
  exercises: ProgramExercise[];
  sets: AthleteExerciseSet[];
  checkins: AthleteDayCheckin[];
  athleteNames: Record<string, string>;
  blockById: Record<string, ProgramBlock>;
  weekById: Record<string, ProgramWeek>;
  dayById: Record<string, ProgramDay>;
  exerciseById: Record<string, ProgramExercise>;
};

export type LoadProgramHierarchyOptions = {
  userId: string;
  role: string;
  /** When set, only load blocks/data for this athlete (coach overzicht/ruwe data). */
  athleteId?: string;
  includeSets?: boolean;
  includeCheckins?: boolean;
  coachBlocksScope?: "all" | "linked-athletes";
};

function indexById<T extends { id: string }>(items: T[]) {
  return Object.fromEntries(items.map((item) => [item.id, item])) as Record<
    string,
    T
  >;
}

function emptyHierarchy(
  partial: Partial<ProgramHierarchy> = {},
): ProgramHierarchy {
  return {
    blocks: [],
    weeks: [],
    days: [],
    exercises: [],
    sets: [],
    checkins: [],
    athleteNames: {},
    blockById: {},
    weekById: {},
    dayById: {},
    exerciseById: {},
    ...partial,
  };
}

export async function loadProgramHierarchy(
  options: LoadProgramHierarchyOptions,
): Promise<{ data: ProgramHierarchy | null; error: string | null }> {
  const {
    userId,
    role,
    athleteId,
    includeSets = true,
    includeCheckins = true,
  } = options;

  const scopedAthleteId =
    athleteId || (!isCoachLikeRole(role) ? userId : undefined);

  let blocksQuery = supabase.from("program_blocks").select("*");

  if (scopedAthleteId) {
    blocksQuery = blocksQuery
      .eq("athlete_id", scopedAthleteId)
      .order("start_date", { ascending: true, nullsFirst: false });
  } else if (isCoachLikeRole(role)) {
    blocksQuery = blocksQuery.order("start_date", {
      ascending: true,
      nullsFirst: false,
    });
  } else {
    blocksQuery = blocksQuery
      .eq("athlete_id", userId)
      .order("start_date", { ascending: true, nullsFirst: false });
  }

  const { data: blocksData, error: blocksError } = await blocksQuery;

  if (blocksError) {
    return { data: null, error: blocksError.message };
  }

  const blocks = (blocksData || []) as ProgramBlock[];
  const blockIds = blocks.map((block) => block.id);

  if (blockIds.length === 0) {
    return { data: emptyHierarchy(), error: null };
  }

  const athleteIds = Array.from(
    new Set(blocks.map((block) => block.athlete_id).filter(Boolean)),
  ) as string[];

  const athleteNames: Record<string, string> = {};

  const [athletesResult, weeksResult] = await Promise.all([
    athleteIds.length > 0
      ? fetchAllByInFilter<{ id: string; full_name: string | null }>(
          "profiles",
          "id",
          athleteIds,
          "id, full_name",
        )
      : Promise.resolve({
          data: [] as Array<{ id: string; full_name: string | null }>,
          error: null as string | null,
        }),
    fetchAllByInFilter<ProgramWeek>(
      "program_weeks",
      "program_block_id",
      blockIds,
      "*",
      [{ column: "week_number", ascending: true }],
    ),
  ]);

  if (athletesResult.error) {
    return { data: null, error: athletesResult.error };
  }

  athletesResult.data.forEach((athlete) => {
    athleteNames[athlete.id] = athlete.full_name || "Onbekende atleet";
  });

  if (weeksResult.error) {
    return { data: null, error: weeksResult.error };
  }

  const weeks = weeksResult.data;
  const weekIds = weeks.map((week) => week.id);

  if (weekIds.length === 0) {
    return {
      data: emptyHierarchy({
        blocks,
        athleteNames,
        blockById: indexById(blocks),
      }),
      error: null,
    };
  }

  const daysResult = await fetchAllByInFilter<ProgramDay>(
    "program_days",
    "program_week_id",
    weekIds,
    "*",
    [{ column: "day_number", ascending: true }],
  );

  if (daysResult.error) {
    return { data: null, error: daysResult.error };
  }

  const days = daysResult.data;
  const dayIds = days.map((day) => day.id);
  const dayIdSet = new Set(dayIds);

  if (dayIds.length === 0) {
    return {
      data: emptyHierarchy({
        blocks,
        weeks,
        athleteNames,
        blockById: indexById(blocks),
        weekById: indexById(weeks),
      }),
      error: null,
    };
  }

  const exercisesResult = await fetchAllByInFilter<ProgramExercise>(
    "program_exercises",
    "program_day_id",
    dayIds,
    "*",
    [
      { column: "exercise_number", ascending: true, nullsFirst: false },
      { column: "created_at", ascending: true },
    ],
  );

  if (exercisesResult.error) {
    return { data: null, error: exercisesResult.error };
  }

  const exercises = exercisesResult.data;
  const exerciseIds = exercises.map((exercise) => exercise.id);
  const exerciseIdSet = new Set(exerciseIds);

  const [setsResult, checkinsResult] = await Promise.all([
    includeSets && exerciseIds.length > 0
      ? scopedAthleteId
        ? fetchAllByAthleteId<AthleteExerciseSet>(
            "athlete_exercise_sets",
            scopedAthleteId,
            "*",
            [{ column: "set_number", ascending: true }],
          )
        : fetchAllByInFilter<AthleteExerciseSet>(
            "athlete_exercise_sets",
            "program_exercise_id",
            exerciseIds,
            "*",
            [{ column: "set_number", ascending: true }],
          )
      : Promise.resolve({
          data: [] as AthleteExerciseSet[],
          error: null as string | null,
        }),
    includeCheckins
      ? scopedAthleteId
        ? fetchAllByAthleteId<AthleteDayCheckin>(
            "athlete_day_checkins",
            scopedAthleteId,
            "*",
          )
        : fetchAllByInFilter<AthleteDayCheckin>(
            "athlete_day_checkins",
            "program_day_id",
            dayIds,
            "*",
          )
      : Promise.resolve({
          data: [] as AthleteDayCheckin[],
          error: null as string | null,
        }),
  ]);

  if (setsResult.error) {
    return { data: null, error: setsResult.error };
  }

  if (checkinsResult.error) {
    return { data: null, error: checkinsResult.error };
  }

  const sets = scopedAthleteId
    ? setsResult.data.filter((row) => exerciseIdSet.has(row.program_exercise_id))
    : setsResult.data;

  const checkins = scopedAthleteId
    ? checkinsResult.data.filter((row) => dayIdSet.has(row.program_day_id))
    : checkinsResult.data;

  return {
    data: {
      blocks,
      weeks,
      days,
      exercises,
      sets,
      checkins,
      athleteNames,
      blockById: indexById(blocks),
      weekById: indexById(weeks),
      dayById: indexById(days),
      exerciseById: indexById(exercises),
    },
    error: null,
  };
}

/** Blocks + weeks only — no days / exercises / sets (fast Ruwe data shell). */
export type ProgramOutline = {
  blocks: ProgramBlock[];
  weeks: ProgramWeek[];
  athleteNames: Record<string, string>;
  weeksByBlockId: Record<string, ProgramWeek[]>;
};

export type ProgramWeekDetail = {
  week: ProgramWeek;
  block: ProgramBlock;
  athleteName: string;
  days: ProgramDay[];
  exercises: ProgramExercise[];
  sets: AthleteExerciseSet[];
  checkins: AthleteDayCheckin[];
  athleteNotes: Array<{
    program_exercise_id: string;
    athlete_id: string;
    notes: string | null;
  }>;
};

export async function loadAthleteProgramOutline(options: {
  userId: string;
  role: string;
  athleteId: string;
}): Promise<{ data: ProgramOutline | null; error: string | null }> {
  const { userId, role, athleteId } = options;
  const scopedAthleteId =
    athleteId || (!isCoachLikeRole(role) ? userId : undefined);

  if (!scopedAthleteId) {
    return { data: null, error: "Geen atleet geselecteerd." };
  }

  const { data: blocksData, error: blocksError } = await supabase
    .from("program_blocks")
    .select("*")
    .eq("athlete_id", scopedAthleteId)
    .order("start_date", { ascending: true, nullsFirst: false });

  if (blocksError) {
    return { data: null, error: blocksError.message };
  }

  const blocks = (blocksData || []) as ProgramBlock[];
  const blockIds = blocks.map((block) => block.id);

  if (blockIds.length === 0) {
    return {
      data: { blocks: [], weeks: [], athleteNames: {}, weeksByBlockId: {} },
      error: null,
    };
  }

  const athleteIds = Array.from(
    new Set(blocks.map((block) => block.athlete_id).filter(Boolean)),
  ) as string[];

  const [athletesResult, weeksResult] = await Promise.all([
    athleteIds.length > 0
      ? fetchAllByInFilter<{ id: string; full_name: string | null }>(
          "profiles",
          "id",
          athleteIds,
          "id, full_name",
        )
      : Promise.resolve({
          data: [] as Array<{ id: string; full_name: string | null }>,
          error: null as string | null,
        }),
    fetchAllByInFilter<ProgramWeek>(
      "program_weeks",
      "program_block_id",
      blockIds,
      "*",
      [{ column: "week_number", ascending: true }],
    ),
  ]);

  if (athletesResult.error) {
    return { data: null, error: athletesResult.error };
  }

  if (weeksResult.error) {
    return { data: null, error: weeksResult.error };
  }

  const athleteNames: Record<string, string> = {};
  athletesResult.data.forEach((athlete) => {
    athleteNames[athlete.id] = athlete.full_name || "Onbekende atleet";
  });

  const weeks = weeksResult.data;
  const weeksByBlockId: Record<string, ProgramWeek[]> = {};
  blocks.forEach((block) => {
    weeksByBlockId[block.id] = [];
  });
  weeks.forEach((week) => {
    if (!weeksByBlockId[week.program_block_id]) {
      weeksByBlockId[week.program_block_id] = [];
    }
    weeksByBlockId[week.program_block_id].push(week);
  });

  return {
    data: { blocks, weeks, athleteNames, weeksByBlockId },
    error: null,
  };
}

/** Day / exercise / set payload for a single week (lazy Ruwe data expand). */
export async function loadProgramWeekDetail(options: {
  weekId: string;
  athleteId: string;
}): Promise<{ data: ProgramWeekDetail | null; error: string | null }> {
  const { weekId, athleteId } = options;

  const { data: weekData, error: weekError } = await supabase
    .from("program_weeks")
    .select("*")
    .eq("id", weekId)
    .maybeSingle();

  if (weekError) {
    return { data: null, error: weekError.message };
  }

  if (!weekData) {
    return { data: null, error: "Week niet gevonden." };
  }

  const week = weekData as ProgramWeek;

  const { data: blockData, error: blockError } = await supabase
    .from("program_blocks")
    .select("*")
    .eq("id", week.program_block_id)
    .maybeSingle();

  if (blockError) {
    return { data: null, error: blockError.message };
  }

  if (!blockData) {
    return { data: null, error: "Block niet gevonden." };
  }

  const block = blockData as ProgramBlock;

  if (block.athlete_id && block.athlete_id !== athleteId) {
    return { data: null, error: "Geen toegang tot deze week." };
  }

  const { data: profileData } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", athleteId)
    .maybeSingle();

  const athleteName = profileData?.full_name || "Atleet";

  const daysResult = await fetchAllByInFilter<ProgramDay>(
    "program_days",
    "program_week_id",
    [weekId],
    "*",
    [{ column: "day_number", ascending: true }],
  );

  if (daysResult.error) {
    return { data: null, error: daysResult.error };
  }

  const days = daysResult.data;
  const dayIds = days.map((day) => day.id);

  if (dayIds.length === 0) {
    return {
      data: {
        week,
        block,
        athleteName,
        days: [],
        exercises: [],
        sets: [],
        checkins: [],
        athleteNotes: [],
      },
      error: null,
    };
  }

  const exercisesResult = await fetchAllByInFilter<ProgramExercise>(
    "program_exercises",
    "program_day_id",
    dayIds,
    "*",
    [
      { column: "exercise_number", ascending: true, nullsFirst: false },
      { column: "created_at", ascending: true },
    ],
  );

  if (exercisesResult.error) {
    return { data: null, error: exercisesResult.error };
  }

  const exercises = exercisesResult.data;
  const exerciseIds = exercises.map((exercise) => exercise.id);
  const exerciseIdSet = new Set(exerciseIds);
  const dayIdSet = new Set(dayIds);

  const [setsResult, checkinsResult, notesResult] = await Promise.all([
    exerciseIds.length > 0
      ? fetchAllByInFilter<AthleteExerciseSet>(
          "athlete_exercise_sets",
          "program_exercise_id",
          exerciseIds,
          "*",
          [{ column: "set_number", ascending: true }],
        )
      : Promise.resolve({
          data: [] as AthleteExerciseSet[],
          error: null as string | null,
        }),
    fetchAllByInFilter<AthleteDayCheckin>(
      "athlete_day_checkins",
      "program_day_id",
      dayIds,
      "*",
    ),
    exerciseIds.length > 0
      ? fetchAllByInFilter<{
          program_exercise_id: string;
          athlete_id: string;
          notes: string | null;
        }>("athlete_exercise_notes", "program_exercise_id", exerciseIds, "*")
      : Promise.resolve({
          data: [] as Array<{
            program_exercise_id: string;
            athlete_id: string;
            notes: string | null;
          }>,
          error: null as string | null,
        }),
  ]);

  if (setsResult.error) {
    return { data: null, error: setsResult.error };
  }

  if (checkinsResult.error) {
    return { data: null, error: checkinsResult.error };
  }

  if (notesResult.error) {
    return { data: null, error: notesResult.error };
  }

  const sets = setsResult.data.filter(
    (row) =>
      exerciseIdSet.has(row.program_exercise_id) && row.athlete_id === athleteId,
  );
  const checkins = checkinsResult.data.filter(
    (row) => dayIdSet.has(row.program_day_id) && row.athlete_id === athleteId,
  );
  const athleteNotes = notesResult.data.filter(
    (note) => note.athlete_id === athleteId,
  );

  return {
    data: {
      week,
      block,
      athleteName,
      days,
      exercises,
      sets,
      checkins,
      athleteNotes,
    },
    error: null,
  };
}
