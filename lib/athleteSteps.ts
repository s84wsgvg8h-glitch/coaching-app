import { supabase } from "@/lib/supabaseClient";

export type AthleteDailyStepRow = {
  athlete_id: string;
  day: string;
  steps: number;
  source: "apple_health" | "health_connect" | "manual";
  synced_at: string;
};

export type AppleHealthPreference = {
  connected: boolean;
  connected_at: string | null;
  last_synced_at: string | null;
};

export type DailyStepInput = {
  day: string;
  steps: number;
  source?: AthleteDailyStepRow["source"];
};

const DEFAULT_APPLE_HEALTH: AppleHealthPreference = {
  connected: false,
  connected_at: null,
  last_synced_at: null,
};

function asAppleHealthPref(raw: unknown): AppleHealthPreference {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_APPLE_HEALTH };
  const obj = raw as Record<string, unknown>;
  return {
    connected: Boolean(obj.connected),
    connected_at: typeof obj.connected_at === "string" ? obj.connected_at : null,
    last_synced_at:
      typeof obj.last_synced_at === "string" ? obj.last_synced_at : null,
  };
}

export async function loadAppleHealthPreference(
  athleteId: string,
): Promise<AppleHealthPreference> {
  const { data } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", athleteId)
    .maybeSingle();

  const prefs =
    data?.preferences && typeof data.preferences === "object"
      ? (data.preferences as Record<string, unknown>)
      : {};

  return asAppleHealthPref(prefs.apple_health);
}

export async function saveAppleHealthPreference(
  athleteId: string,
  patch: Partial<AppleHealthPreference>,
) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", athleteId)
    .maybeSingle();

  const base =
    profile?.preferences && typeof profile.preferences === "object"
      ? (profile.preferences as Record<string, unknown>)
      : {};

  const current = asAppleHealthPref(base.apple_health);
  const next: AppleHealthPreference = {
    connected: patch.connected ?? current.connected,
    connected_at:
      patch.connected_at !== undefined ? patch.connected_at : current.connected_at,
    last_synced_at:
      patch.last_synced_at !== undefined
        ? patch.last_synced_at
        : current.last_synced_at,
  };

  const { error } = await supabase
    .from("profiles")
    .update({
      preferences: {
        ...base,
        apple_health: next,
      },
    })
    .eq("id", athleteId);

  return { preference: next, error };
}

export async function loadAthleteDailySteps(
  athleteId: string,
  days = 7,
): Promise<AthleteDailyStepRow[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (Math.max(1, days) - 1));
  const startDay = toLocalDayString(start);

  const { data, error } = await supabase
    .from("athlete_daily_steps")
    .select("athlete_id, day, steps, source, synced_at")
    .eq("athlete_id", athleteId)
    .gte("day", startDay)
    .order("day", { ascending: false });

  if (error) {
    console.error("loadAthleteDailySteps", error.message);
    return [];
  }

  return (data ?? []) as AthleteDailyStepRow[];
}

export async function upsertAthleteDailySteps(
  athleteId: string,
  rows: DailyStepInput[],
) {
  if (rows.length === 0) return { error: null };

  const syncedAt = new Date().toISOString();
  const payload = rows.map((row) => ({
    athlete_id: athleteId,
    day: row.day,
    steps: Math.max(0, Math.round(row.steps)),
    source: row.source ?? "apple_health",
    synced_at: syncedAt,
    updated_at: syncedAt,
  }));

  const { error } = await supabase
    .from("athlete_daily_steps")
    .upsert(payload, { onConflict: "athlete_id,day" });

  return { error, syncedAt };
}

/** YYYY-MM-DD in the device's local timezone. */
export function toLocalDayString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatSteps(value: number): string {
  return new Intl.NumberFormat("nl-NL").format(Math.max(0, Math.round(value)));
}
