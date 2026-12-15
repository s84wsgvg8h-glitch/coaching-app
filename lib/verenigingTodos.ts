import { getAuthSessionToken } from "@/lib/coachApiAuth";
import {
  enrichClubMembersWithAthleteProfiles,
  memberNeedsRequiredDopingModule,
  type KnkfClubMember,
} from "@/lib/knkfClubMembers";
import {
  findSimilarClubMemberSuggestion,
  findUniqueAthleteNameMatch,
  findUniqueClubMemberMatch,
} from "@/lib/knkfNameMatch";
import { isOptionalTextFieldComplete } from "@/lib/optionalFieldDash";
import { applyAthleteScope, loadCoachOrgContext } from "@/lib/orgAthleteScope";
import { supabase } from "@/lib/supabaseClient";
import {
  isNameLinkDismissed,
  loadDismissedVerenigingNameLinks,
} from "@/lib/verenigingNameLinks";
import {
  loadCustomVerenigingTodos,
  type CustomVerenigingTodoArea,
} from "@/lib/verenigingCustomTodos";
import {
  isVerenigingTodoDismissed,
  loadDismissedVerenigingTodos,
  verenigingTodoSubjectKey,
} from "@/lib/verenigingTodoDismissals";

export type VerenigingTodoKind =
  | "doping_incomplete"
  | "missing_fields"
  | "name_link_suggestion"
  | "not_in_club"
  | "custom";

export type VerenigingTodoItem = {
  id: string;
  kind: VerenigingTodoKind;
  athleteName: string;
  athleteId: string | null;
  detail: string;
  /** Club-portal name proposed for name_link_suggestion. */
  suggestedClubName?: string | null;
  /** Stable id for custom todos (dismiss/delete). */
  customId?: string | null;
  /** Category for custom todos. Absent on legacy rows and on auto todos. */
  area?: CustomVerenigingTodoArea | null;
};

export type VerenigingTodoAthleteOption = {
  id: string;
  full_name: string | null;
};

export type VerenigingTodosResult = {
  configured: boolean;
  clubName: string | null;
  items: VerenigingTodoItem[];
  members: KnkfClubMember[];
  athletes: VerenigingTodoAthleteOption[];
};

type ClubMembersApiResponse = {
  configured?: boolean;
  clubName?: string | null;
  members?: KnkfClubMember[];
  error?: string;
};

type AthleteRow = {
  id: string;
  full_name: string | null;
  lidnummer: string | null;
  geboortedatum: string | null;
};

const KIND_ORDER: Record<VerenigingTodoKind, number> = {
  custom: 0,
  doping_incomplete: 1,
  name_link_suggestion: 2,
  missing_fields: 3,
  not_in_club: 4,
};

function missingFieldsDetail(missingLidnummer: boolean, missingDob: boolean) {
  if (missingLidnummer && missingDob) return "lidnummer + geboortedatum";
  if (missingLidnummer) return "lidnummer";
  return "geboortedatum";
}

async function fetchClubMembersFromApi(): Promise<{
  configured: boolean;
  clubName: string | null;
  members: KnkfClubMember[];
}> {
  const token = await getAuthSessionToken();
  const response = await fetch("/api/knkf-club-members", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await response.json()) as ClubMembersApiResponse;

  if (response.status === 503) {
    return { configured: false, clubName: null, members: [] };
  }

  if (!response.ok) {
    throw new Error(json.error || "Clubleden ophalen mislukt.");
  }

  return {
    configured: true,
    clubName: json.clubName || null,
    members: json.members || [],
  };
}

async function loadCoachAthletes(coachId: string): Promise<AthleteRow[]> {
  const ctx = await loadCoachOrgContext(coachId);
  if (!ctx) return [];

  let query = supabase
    .from("profiles")
    .select("id, full_name, lidnummer, geboortedatum")
    .eq("role", "atleet")
    .order("full_name", { ascending: true });

  query = applyAthleteScope(query, ctx);

  const { data, error } = await query;
  if (error) {
    console.error("Vereniging todos: atleten laden mislukt", error.message);
    return [];
  }

  return (data || []) as AthleteRow[];
}

export async function loadVerenigingTodos(
  coachId: string,
): Promise<VerenigingTodosResult> {
  if (!coachId) {
    return {
      configured: false,
      clubName: null,
      items: [],
      members: [],
      athletes: [],
    };
  }

  const club = await fetchClubMembersFromApi();
  if (!club.configured) {
    return {
      configured: false,
      clubName: null,
      items: [],
      members: [],
      athletes: [],
    };
  }

  const [athletes, dismissedLinks, dismissedTodos, customTodos] =
    await Promise.all([
      loadCoachAthletes(coachId),
      loadDismissedVerenigingNameLinks(coachId),
      loadDismissedVerenigingTodos(coachId),
      loadCustomVerenigingTodos(coachId),
    ]);

  const members = enrichClubMembersWithAthleteProfiles(
    club.members,
    athletes,
  );
  const items: VerenigingTodoItem[] = [];

  const matchedMemberNames = new Set<string>();
  for (const athlete of athletes) {
    const member = findUniqueClubMemberMatch(
      athlete.full_name?.trim() || "",
      members,
    );
    if (member) matchedMemberNames.add(member.name);
  }

  const unmatchedMembers = members.filter(
    (member) => !matchedMemberNames.has(member.name),
  );

  for (const athlete of athletes) {
    const appName = athlete.full_name?.trim() || "Atleet";
    const member = findUniqueClubMemberMatch(appName, members);

    if (member) {
      const missingLidnummer = !isOptionalTextFieldComplete(athlete.lidnummer);
      const missingDob = !athlete.geboortedatum?.trim();
      if (missingLidnummer || missingDob) {
        items.push({
          id: `missing-fields:${athlete.id}`,
          kind: "missing_fields",
          athleteName: member.name,
          athleteId: athlete.id,
          detail: missingFieldsDetail(missingLidnummer, missingDob),
        });
      }
      continue;
    }

    const suggestion = findSimilarClubMemberSuggestion(
      appName,
      unmatchedMembers,
    );

    if (
      suggestion &&
      !isNameLinkDismissed(dismissedLinks, athlete.id, suggestion.name)
    ) {
      items.push({
        id: `name-link:${athlete.id}:${suggestion.name}`,
        kind: "name_link_suggestion",
        athleteName: appName,
        athleteId: athlete.id,
        suggestedClubName: suggestion.name,
        detail: `Is ${suggestion.name} → ${appName}?`,
      });
      continue;
    }

    items.push({
      id: `not-in-club:${athlete.id}`,
      kind: "not_in_club",
      athleteName: appName,
      athleteId: athlete.id,
      detail: "niet in vereniging",
    });
  }

  for (const member of members) {
    if (!memberNeedsRequiredDopingModule(member)) continue;

    const matchedAthlete = findUniqueAthleteNameMatch(member.name, athletes);

    items.push({
      id: `doping:${member.name}`,
      kind: "doping_incomplete",
      athleteName: member.name,
      athleteId: matchedAthlete?.id ?? null,
      detail: "dopingmodule",
    });
  }

  for (const custom of customTodos) {
    items.push({
      id: `custom:${custom.id}`,
      kind: "custom",
      athleteName: custom.athleteName?.trim() || "",
      athleteId: custom.athleteId,
      detail: custom.text,
      customId: custom.id,
      area: custom.area,
    });
  }

  const visibleItems = items.filter((item) => {
    const subjectKey = verenigingTodoSubjectKey({
      athleteId: item.athleteId,
      athleteName: item.athleteName,
      customId: item.customId,
    });
    return !isVerenigingTodoDismissed(dismissedTodos, item.kind, subjectKey);
  });

  visibleItems.sort((a, b) => {
    const kindDiff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (kindDiff !== 0) return kindDiff;
    const aLabel = a.athleteName.trim() || a.detail;
    const bLabel = b.athleteName.trim() || b.detail;
    return aLabel.localeCompare(bLabel, "nl");
  });

  return {
    configured: true,
    clubName: club.clubName,
    items: visibleItems,
    members,
    athletes: athletes.map((athlete) => ({
      id: athlete.id,
      full_name: athlete.full_name,
    })),
  };
}
