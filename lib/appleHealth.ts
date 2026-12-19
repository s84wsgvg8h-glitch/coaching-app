"use client";

import {
  loadAppleHealthPreference,
  saveAppleHealthPreference,
  toLocalDayString,
  upsertAthleteDailySteps,
  type DailyStepInput,
} from "@/lib/athleteSteps";

const STEPS_DATA_TYPE = "steps" as const;
const SYNC_LOOKBACK_DAYS = 14;

export type AppleHealthAvailability =
  | { available: true; platform: "ios" | "android" }
  | { available: false; reason: string; platform?: string };

async function isNativePlatform(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const { Capacitor } = await import("@capacitor/core");
  return Capacitor.isNativePlatform();
}

export async function getAppleHealthAvailability(): Promise<AppleHealthAvailability> {
  if (!(await isNativePlatform())) {
    return {
      available: false,
      reason: "web",
      platform: "web",
    };
  }

  try {
    const { Health } = await import("@capgo/capacitor-health");
    const result = await Health.isAvailable();
    if (!result.available) {
      return {
        available: false,
        reason: result.reason || "unavailable",
        platform: result.platform,
      };
    }
    if (result.platform !== "ios" && result.platform !== "android") {
      return {
        available: false,
        reason: "unsupported_platform",
        platform: result.platform,
      };
    }
    return { available: true, platform: result.platform };
  } catch {
    return {
      available: false,
      reason: "plugin_missing",
    };
  }
}

export async function requestAppleHealthStepsAccess(): Promise<{
  granted: boolean;
  error: Error | null;
}> {
  const availability = await getAppleHealthAvailability();
  if (!availability.available) {
    return {
      granted: false,
      error: new Error(
        "Apple Health is alleen beschikbaar in de Limitless Coaching iPhone-app.",
      ),
    };
  }

  try {
    const { Health } = await import("@capgo/capacitor-health");
    const status = await Health.requestAuthorization({
      read: [STEPS_DATA_TYPE],
      write: [],
    });

    // HealthKit does not expose per-type read grants reliably; the plugin maps
    // `.unnecessary` → readAuthorized and `.shouldRequest` → readDenied.
    const granted =
      status.readAuthorized.includes(STEPS_DATA_TYPE) ||
      !status.readDenied.includes(STEPS_DATA_TYPE);
    if (!granted) {
      return {
        granted: false,
        error: new Error(
          "Geen toegang tot stappen. Controleer de rechten in de Gezondheid-app.",
        ),
      };
    }

    return { granted: true, error: null };
  } catch (error) {
    return {
      granted: false,
      error:
        error instanceof Error
          ? error
          : new Error("Apple Health autorisatie mislukt."),
    };
  }
}

export async function checkAppleHealthStepsAccess(): Promise<boolean> {
  const availability = await getAppleHealthAvailability();
  if (!availability.available) return false;

  try {
    const { Health } = await import("@capgo/capacitor-health");
    const status = await Health.checkAuthorization({
      read: [STEPS_DATA_TYPE],
      write: [],
    });
    if (status.readAuthorized.includes(STEPS_DATA_TYPE)) return true;
    if (status.readDenied.includes(STEPS_DATA_TYPE)) return false;

    // Ambiguous on some iOS versions — probe a same-day aggregate read.
    const end = new Date();
    const start = startOfLocalDay(new Date());
    await Health.queryAggregated({
      dataType: STEPS_DATA_TYPE,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      bucket: "day",
      aggregation: "sum",
    });
    return true;
  } catch {
    return false;
  }
}

function startOfLocalDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

async function readDailyStepTotals(lookbackDays = SYNC_LOOKBACK_DAYS): Promise<
  DailyStepInput[]
> {
  const { Health } = await import("@capgo/capacitor-health");
  const end = new Date();
  const start = startOfLocalDay(new Date());
  start.setDate(start.getDate() - (lookbackDays - 1));

  const { samples } = await Health.queryAggregated({
    dataType: STEPS_DATA_TYPE,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    bucket: "day",
    aggregation: "sum",
  });

  const byDay = new Map<string, number>();

  for (const sample of samples) {
    const day = toLocalDayString(new Date(sample.startDate));
    const value = Math.max(0, Math.round(Number(sample.value) || 0));
    byDay.set(day, (byDay.get(day) ?? 0) + value);
  }

  return Array.from(byDay.entries()).map(([day, steps]) => ({
    day,
    steps,
    source: "apple_health" as const,
  }));
}

export async function syncAppleHealthSteps(athleteId: string): Promise<{
  rows: DailyStepInput[];
  syncedAt: string | null;
  error: Error | null;
}> {
  const availability = await getAppleHealthAvailability();
  if (!availability.available) {
    return {
      rows: [],
      syncedAt: null,
      error: new Error("Apple Health is niet beschikbaar op dit apparaat."),
    };
  }

  const hasAccess = await checkAppleHealthStepsAccess();
  if (!hasAccess) {
    return {
      rows: [],
      syncedAt: null,
      error: new Error("Geen Apple Health-toegang voor stappen."),
    };
  }

  try {
    const rows = await readDailyStepTotals();
    const { error, syncedAt } = await upsertAthleteDailySteps(athleteId, rows);
    if (error) {
      return {
        rows: [],
        syncedAt: null,
        error: new Error(error.message),
      };
    }

    await saveAppleHealthPreference(athleteId, {
      connected: true,
      last_synced_at: syncedAt ?? new Date().toISOString(),
    });

    return { rows, syncedAt: syncedAt ?? new Date().toISOString(), error: null };
  } catch (error) {
    return {
      rows: [],
      syncedAt: null,
      error:
        error instanceof Error
          ? error
          : new Error("Stappen synchroniseren mislukt."),
    };
  }
}

export async function connectAppleHealth(athleteId: string): Promise<{
  error: Error | null;
}> {
  const { granted, error } = await requestAppleHealthStepsAccess();
  if (!granted) return { error };

  const now = new Date().toISOString();
  const { error: prefError } = await saveAppleHealthPreference(athleteId, {
    connected: true,
    connected_at: now,
  });
  if (prefError) {
    return { error: new Error(prefError.message) };
  }

  const syncResult = await syncAppleHealthSteps(athleteId);
  return { error: syncResult.error };
}

export async function disconnectAppleHealth(athleteId: string): Promise<{
  error: Error | null;
}> {
  const { error } = await saveAppleHealthPreference(athleteId, {
    connected: false,
  });
  return { error: error ? new Error(error.message) : null };
}

/** Background sync when the native app becomes active (no UI). */
export async function maybeSyncAppleHealthOnResume(athleteId: string | null) {
  if (!athleteId) return;
  if (!(await isNativePlatform())) return;

  const pref = await loadAppleHealthPreference(athleteId);
  if (!pref.connected) return;

  const hasAccess = await checkAppleHealthStepsAccess();
  if (!hasAccess) return;

  await syncAppleHealthSteps(athleteId);
}
