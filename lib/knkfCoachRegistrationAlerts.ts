import { supabase } from "@/lib/supabaseClient";
import { KNKF_COACH_REG_TODO_KIND } from "@/lib/knkfNominationsSync";

export type KnkfCoachRegistrationNeed = {
  todoId: string;
  athleteId: string;
  athleteName: string;
  competitionName: string;
  dueAt: string | null;
  dueLabel: string;
  dueTone: "upcoming" | "today" | "overdue";
};

function formatDue(dueAt: string | null): {
  dueLabel: string;
  dueTone: "upcoming" | "today" | "overdue";
} {
  if (!dueAt) {
    return { dueLabel: "open", dueTone: "upcoming" };
  }

  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) {
    return { dueLabel: "open", dueTone: "upcoming" };
  }

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfDue = new Date(due);
  startOfDue.setHours(0, 0, 0, 0);
  const dayDiff = Math.round(
    (startOfDue.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (due.getTime() < now.getTime()) {
    return { dueLabel: "verlopen", dueTone: "overdue" };
  }
  if (dayDiff === 0) {
    return { dueLabel: "vandaag", dueTone: "today" };
  }
  if (dayDiff === 1) {
    return { dueLabel: "morgen", dueTone: "upcoming" };
  }

  const weekday = due.toLocaleDateString("nl-NL", { weekday: "long" });
  return { dueLabel: weekday, dueTone: "upcoming" };
}

function parseTitle(title: string): {
  athleteName: string;
  competitionName: string;
} {
  // "Coach inschrijven: {athlete} · {meet}"
  const stripped = title.replace(/^Coach inschrijven:\s*/i, "").trim();
  const parts = stripped.split(/\s·\s/);
  if (parts.length >= 2) {
    return {
      athleteName: parts[0]!.trim(),
      competitionName: parts.slice(1).join(" · ").trim(),
    };
  }
  return { athleteName: stripped || "Atleet", competitionName: "Wedstrijd" };
}

export async function loadKnkfCoachRegistrationNeeds(
  coachId: string,
): Promise<KnkfCoachRegistrationNeed[]> {
  if (!coachId) return [];

  const { data, error } = await supabase
    .from("coach_todos")
    .select("id, title, athlete_id, due_at, completed")
    .eq("coach_id", coachId)
    .eq("kind", KNKF_COACH_REG_TODO_KIND)
    .eq("completed", false)
    .order("due_at", { ascending: true, nullsFirst: false });

  if (error || !data?.length) return [];

  const now = Date.now();
  const needs: KnkfCoachRegistrationNeed[] = [];

  for (const row of data) {
    // Hide items whose coach-registration deadline has clearly passed
    // (keep a small grace window so "verlopen" still shows briefly).
    if (row.due_at) {
      const dueMs = new Date(row.due_at as string).getTime();
      if (!Number.isNaN(dueMs) && dueMs < now - 36 * 60 * 60 * 1000) {
        continue;
      }
    }

    const { athleteName, competitionName } = parseTitle(
      String(row.title || ""),
    );
    const due = formatDue((row.due_at as string | null) ?? null);

    needs.push({
      todoId: row.id as string,
      athleteId: (row.athlete_id as string) || "",
      athleteName,
      competitionName,
      dueAt: (row.due_at as string | null) ?? null,
      dueLabel: due.dueLabel,
      dueTone: due.dueTone,
    });
  }

  return needs;
}

/** Mark one open coach-registration reminder done. Does not delete the row. */
export async function completeKnkfCoachRegistrationNeed(
  coachId: string,
  todoId: string,
) {
  if (!coachId || !todoId) {
    return { error: new Error("Ongeldige coach-inschrijving."), updated: false };
  }

  const completedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("coach_todos")
    .update({
      completed: true,
      completed_at: completedAt,
      kanban_status: "done",
      updated_at: completedAt,
    })
    .eq("id", todoId)
    .eq("coach_id", coachId)
    .eq("kind", KNKF_COACH_REG_TODO_KIND)
    .eq("completed", false)
    .select("id");

  if (error) return { error, updated: false };
  return { error: null, updated: (data?.length ?? 0) > 0 };
}
