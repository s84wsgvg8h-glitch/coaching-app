import { normalizeKnkfPersonName } from "@/lib/knkfNameMatch";
import { supabase } from "@/lib/supabaseClient";

const PREFS_KEY = "vereniging_name_links";

export type DismissedNameLink = {
  athleteId: string;
  clubName: string;
};

type NameLinksPrefs = {
  dismissed: DismissedNameLink[];
};

function parseNameLinksPrefs(raw: unknown): NameLinksPrefs {
  const root =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const block =
    root[PREFS_KEY] && typeof root[PREFS_KEY] === "object"
      ? (root[PREFS_KEY] as Record<string, unknown>)
      : {};
  const dismissedRaw = Array.isArray(block.dismissed) ? block.dismissed : [];
  const dismissed: DismissedNameLink[] = [];

  for (const entry of dismissedRaw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const athleteId =
      typeof row.athleteId === "string" ? row.athleteId.trim() : "";
    const clubName =
      typeof row.clubName === "string" ? row.clubName.trim() : "";
    if (!athleteId || !clubName) continue;
    dismissed.push({ athleteId, clubName });
  }

  return { dismissed };
}

export function isNameLinkDismissed(
  dismissed: DismissedNameLink[],
  athleteId: string,
  clubName: string,
) {
  const clubKey = normalizeKnkfPersonName(clubName);
  return dismissed.some(
    (row) =>
      row.athleteId === athleteId &&
      normalizeKnkfPersonName(row.clubName) === clubKey,
  );
}

export async function loadDismissedVerenigingNameLinks(
  coachId: string,
): Promise<DismissedNameLink[]> {
  if (!coachId) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", coachId)
    .maybeSingle();

  if (error) {
    console.error(
      "Vereniging name-links: preferences laden mislukt",
      error.message,
    );
    return [];
  }

  return parseNameLinksPrefs(data?.preferences).dismissed;
}

async function patchCoachNameLinkPrefs(
  coachId: string,
  nextDismissed: DismissedNameLink[],
) {
  const { data: profile, error: loadError } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", coachId)
    .maybeSingle();

  if (loadError) {
    return { error: loadError };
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
          dismissed: nextDismissed,
        },
      },
    })
    .eq("id", coachId);

  return { error };
}

/** Remember a rejected club ↔ app name pair on the coach preferences JSON. */
export async function dismissVerenigingNameLink(
  coachId: string,
  athleteId: string,
  clubName: string,
) {
  const current = await loadDismissedVerenigingNameLinks(coachId);
  if (isNameLinkDismissed(current, athleteId, clubName)) {
    return { error: null };
  }

  return patchCoachNameLinkPrefs(coachId, [
    ...current,
    { athleteId, clubName: clubName.trim() },
  ]);
}

/**
 * Accept suggestion: set athlete full_name to the club-portal name so strict
 * matching picks them up on the next load.
 */
export async function acceptVerenigingNameLink(
  athleteId: string,
  clubName: string,
) {
  const nextName = clubName.trim();
  if (!athleteId || !nextName) {
    return { error: new Error("Ongeldige naamkoppeling.") };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: nextName })
    .eq("id", athleteId);

  return { error };
}
