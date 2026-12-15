import { supabase } from "@/lib/supabaseClient";

const PREFS_KEY = "vereniging_custom_todos";

export const CUSTOM_VERENIGING_TODO_AREAS = [
  "algemeen",
  "coaching",
  "vereniging",
] as const;

export type CustomVerenigingTodoArea =
  (typeof CUSTOM_VERENIGING_TODO_AREAS)[number];

export const CUSTOM_VERENIGING_TODO_AREA_LABELS: Record<
  CustomVerenigingTodoArea,
  string
> = {
  algemeen: "Algemeen",
  coaching: "Coaching",
  vereniging: "Vereniging",
};

export type CustomVerenigingTodo = {
  id: string;
  text: string;
  /** Missing on rows created before categories replaced athlete assignment. */
  area: CustomVerenigingTodoArea | null;
  athleteId: string | null;
  athleteName: string | null;
  createdAt: string;
};

type StoredCustomVerenigingTodo = {
  id: string;
  text: string;
  createdAt: string;
  area?: CustomVerenigingTodoArea;
  athleteId?: string;
  athleteName?: string;
};

export function isCustomVerenigingTodoArea(
  value: unknown,
): value is CustomVerenigingTodoArea {
  return (
    value === "algemeen" || value === "coaching" || value === "vereniging"
  );
}

function parseCustomTodos(raw: unknown): CustomVerenigingTodo[] {
  const root =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const block =
    root[PREFS_KEY] && typeof root[PREFS_KEY] === "object"
      ? (root[PREFS_KEY] as Record<string, unknown>)
      : {};
  const rows = Array.isArray(block.items) ? block.items : [];
  const items: CustomVerenigingTodo[] = [];

  for (const entry of rows) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!id || !text) continue;
    items.push({
      id,
      text,
      area: isCustomVerenigingTodoArea(row.area) ? row.area : null,
      athleteId:
        typeof row.athleteId === "string" && row.athleteId.trim()
          ? row.athleteId.trim()
          : null,
      athleteName:
        typeof row.athleteName === "string" && row.athleteName.trim()
          ? row.athleteName.trim()
          : null,
      createdAt:
        typeof row.createdAt === "string" && row.createdAt.trim()
          ? row.createdAt
          : new Date(0).toISOString(),
    });
  }

  return items;
}

function storedCustomTodo(todo: CustomVerenigingTodo): StoredCustomVerenigingTodo {
  const stored: StoredCustomVerenigingTodo = {
    id: todo.id,
    text: todo.text,
    createdAt: todo.createdAt,
  };

  if (todo.area) {
    stored.area = todo.area;
    return stored;
  }

  if (todo.athleteId) stored.athleteId = todo.athleteId;
  if (todo.athleteName) stored.athleteName = todo.athleteName;
  return stored;
}

async function readCoachPreferences(coachId: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", coachId)
    .maybeSingle();

  if (error) return { preferences: null as Record<string, unknown> | null, error };
  const preferences =
    data?.preferences && typeof data.preferences === "object"
      ? (data.preferences as Record<string, unknown>)
      : {};
  return { preferences, error: null };
}

async function writeCustomTodos(
  coachId: string,
  preferences: Record<string, unknown>,
  items: CustomVerenigingTodo[],
) {
  return supabase
    .from("profiles")
    .update({
      preferences: {
        ...preferences,
        [PREFS_KEY]: {
          items: items.map(storedCustomTodo),
        },
      },
    })
    .eq("id", coachId);
}

export async function loadCustomVerenigingTodos(
  coachId: string,
): Promise<CustomVerenigingTodo[]> {
  if (!coachId) return [];
  const { preferences, error } = await readCoachPreferences(coachId);
  if (error) {
    console.error(
      "Vereniging custom todos: preferences laden mislukt",
      error.message,
    );
    return [];
  }
  return parseCustomTodos(preferences);
}

export async function addCustomVerenigingTodo(
  coachId: string,
  input: {
    text: string;
    area: CustomVerenigingTodoArea;
  },
) {
  const text = input.text.trim();
  if (!coachId || !text) {
    return { error: new Error("Vul een to-do in."), todo: null };
  }

  const area = isCustomVerenigingTodoArea(input.area) ? input.area : "algemeen";

  const { preferences, error: loadError } = await readCoachPreferences(coachId);
  if (loadError || !preferences) {
    return { error: loadError || new Error("Preferences laden mislukt."), todo: null };
  }

  const current = parseCustomTodos(preferences);
  const todo: CustomVerenigingTodo = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `custom-${Date.now()}`,
    text,
    area,
    athleteId: null,
    athleteName: null,
    createdAt: new Date().toISOString(),
  };

  const { error } = await writeCustomTodos(coachId, preferences, [
    todo,
    ...current,
  ]);

  return { error, todo: error ? null : todo };
}

export async function removeCustomVerenigingTodo(
  coachId: string,
  todoId: string,
) {
  if (!coachId || !todoId) {
    return { error: new Error("Ongeldige to-do.") };
  }

  const { preferences, error: loadError } = await readCoachPreferences(coachId);
  if (loadError || !preferences) {
    return { error: loadError || new Error("Preferences laden mislukt.") };
  }

  const current = parseCustomTodos(preferences);
  const next = current.filter((item) => item.id !== todoId);

  const { error } = await writeCustomTodos(coachId, preferences, next);

  return { error };
}
