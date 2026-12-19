import { normalizeKnkfPersonName } from "@/lib/knkfNameMatch";
import { supabase } from "@/lib/supabaseClient";

const PREFS_KEY = "vereniging_todo_dismissals";

export type DismissableVerenigingTodoKind =
  | "doping_incomplete"
  | "missing_fields"
  | "name_link_suggestion"
  | "not_in_club"
  | "custom";

export type DismissedVerenigingTodo = {
  kind: DismissableVerenigingTodoKind;
  /** Athlete profile id when known; otherwise a stable name key. */
  subjectKey: string;
};

const VALID_KINDS = new Set<DismissableVerenigingTodoKind>([
  "doping_incomplete",
  "missing_fields",
  "name_link_suggestion",
  "not_in_club",
  "custom",
]);

export function verenigingTodoSubjectKey(input: {
  athleteId?: string | null;
  athleteName?: string | null;
  customId?: string | null;
}) {
  const customId = input.customId?.trim();
  if (customId) return `custom:${customId}`;
  const athleteId = input.athleteId?.trim();
  if (athleteId) return `athlete:${athleteId}`;
  const name = normalizeKnkfPersonName(input.athleteName || "");
  return name ? `name:${name}` : "";
}

function parseDismissals(raw: unknown): DismissedVerenigingTodo[] {
  const root =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const block =
    root[PREFS_KEY] && typeof root[PREFS_KEY] === "object"
      ? (root[PREFS_KEY] as Record<string, unknown>)
      : {};
  const rows = Array.isArray(block.dismissed) ? block.dismissed : [];
  const dismissed: DismissedVerenigingTodo[] = [];

  for (const entry of rows) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const kind =
      typeof row.kind === "string"
        ? (row.kind as DismissableVerenigingTodoKind)
        : null;
    const subjectKey =
      typeof row.subjectKey === "string" ? row.subjectKey.trim() : "";
    if (!kind || !VALID_KINDS.has(kind) || !subjectKey) continue;
    dismissed.push({ kind, subjectKey });
  }

  return dismissed;
}

export function isVerenigingTodoDismissed(
  dismissed: DismissedVerenigingTodo[],
  kind: DismissableVerenigingTodoKind,
  subjectKey: string,
) {
  if (!subjectKey) return false;
  return dismissed.some(
    (row) => row.kind === kind && row.subjectKey === subjectKey,
  );
}

export async function loadDismissedVerenigingTodos(
  coachId: string,
): Promise<DismissedVerenigingTodo[]> {
  if (!coachId) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", coachId)
    .maybeSingle();

  if (error) {
    console.error(
      "Vereniging todo-dismissals: preferences laden mislukt",
      error.message,
    );
    return [];
  }

  return parseDismissals(data?.preferences);
}

export async function dismissVerenigingTodo(
  coachId: string,
  kind: DismissableVerenigingTodoKind,
  subject: {
    athleteId?: string | null;
    athleteName?: string | null;
    customId?: string | null;
  },
) {
  const subjectKey = verenigingTodoSubjectKey(subject);
  if (!coachId || !subjectKey) {
    return { error: new Error("Ongeldige to-do om te negeren.") };
  }

  const { data: profile, error: loadError } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", coachId)
    .maybeSingle();

  if (loadError) return { error: loadError };

  const current = parseDismissals(profile?.preferences);
  if (isVerenigingTodoDismissed(current, kind, subjectKey)) {
    return { error: null };
  }

  const base =
    profile?.preferences && typeof profile.preferences === "object"
      ? (profile.preferences as Record<string, unknown>)
      : {};

  const { error } = await supabase
    .from("profiles")
    .update({
      preferences: {
        ...base,
        [PREFS_KEY]: {
          dismissed: [...current, { kind, subjectKey }],
        },
      },
    })
    .eq("id", coachId);

  return { error };
}
