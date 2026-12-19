import type { SupabaseClient } from "@supabase/supabase-js";
import type { KnkfCalendarEvent } from "@/lib/knkfCalendarSync";
import {
  fetchKnkfClubMembers,
  isKnkfClubPortalConfigured,
} from "@/lib/knkfClubMembers";
import {
  findUniqueAthleteNameMatch,
  findUniqueClubMemberMatch,
  isClubNameUpgrade,
  knkfNamesMatch,
  normalizeKnkfPersonName,
  type NamedAthlete,
} from "@/lib/knkfNameMatch";

const KNKF_ORIGIN = "https://knkf-sectiepowerliften.nl";
const KNKF_WWW_ORIGIN = "https://www.knkf-sectiepowerliften.nl";

export const KNKF_COACH_REG_TODO_KIND = "knkf_coach_registration";

export function knkfCoachRegAutoKey(athleteId: string, competitionId: string) {
  return `knkf-coach-reg:${athleteId}:${competitionId}`;
}

export type KnkfNominationLifter = {
  name: string;
  club: string;
  className: string;
  category: string;
};

export type KnkfNominationPage = {
  url: string;
  title: string;
  lifters: KnkfNominationLifter[];
  /** athlete name (normalized) → registered coach name on KNKF */
  registeredCoachByAthlete: Map<string, string>;
  participantDeadlineAt: string | null;
  coachDeadlineAt: string | null;
};

export type KnkfNominationsSyncResult = {
  meetsScraped: number;
  nominationsParsed: number;
  linked: number;
  alreadyLinked: number;
  unmatched: number;
  ambiguous: number;
  coachTodosUpserted: number;
  coachTodosRemoved: number;
  linksRemoved: number;
  errors: string[];
};

const DUTCH_MONTHS: Record<string, number> = {
  januari: 1,
  februari: 2,
  maart: 3,
  april: 4,
  mei: 5,
  juni: 6,
  juli: 7,
  augustus: 8,
  september: 9,
  oktober: 10,
  november: 11,
  december: 12,
};

function stripHtml(value: string) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteKnkfUrl(pathOrUrl: string) {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const path = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${KNKF_WWW_ORIGIN}${path}`;
}

async function fetchKnkfHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "LimitlessCoachingApp/1.0 (+nominations-sync)",
      Accept: "text/html",
    },
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error(`KNKF pagina ophalen mislukt (${response.status}): ${url}`);
  }

  return response.text();
}

/** Parse Dutch deadline strings like "23 november 2026 11:00 uur". */
export function parseDutchDateTime(raw: string): string | null {
  const cleaned = raw
    .replace(/\buur\b/gi, "")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const match = cleaned.match(
    /^(\d{1,2})\s+([A-Za-zëé]+)\s+(\d{4})(?:\s+(\d{1,2})[:.](\d{2}))?$/i,
  );
  if (!match) return null;

  const day = Number(match[1]);
  const month = DUTCH_MONTHS[match[2]!.toLowerCase()];
  const year = Number(match[3]);
  const hour = match[4] != null ? Number(match[4]) : 23;
  const minute = match[5] != null ? Number(match[5]) : 59;

  if (!month || !Number.isFinite(day) || !Number.isFinite(year)) return null;

  // Store as Europe/Amsterdam wall time encoded as ISO without converting
  // through local server TZ: build UTC offset +01/+02 roughly via Date.
  // Prefer explicit offset +01:00 for NL winter; DST-aware enough for deadlines.
  const pad = (n: number) => String(n).padStart(2, "0");
  const provisional = new Date(
    `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+01:00`,
  );
  if (Number.isNaN(provisional.getTime())) return null;
  return provisional.toISOString();
}

export function extractNominationDeadlines(html: string): {
  participantDeadlineAt: string | null;
  coachDeadlineAt: string | null;
} {
  const text = stripHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " "),
  );

  let participantDeadlineAt: string | null = null;
  let coachDeadlineAt: string | null = null;

  const participantMatch = text.match(
    /(\d{1,2}\s+[A-Za-zëé]+\s+\d{4}(?:\s+\d{1,2}[:.]\d{2})?(?:\s*uur)?)\s+Sluiting inschrijf- en wijzigingstermijn deelnemers/i,
  );
  if (participantMatch) {
    participantDeadlineAt = parseDutchDateTime(participantMatch[1]!);
  }

  const coachMatch = text.match(
    /(\d{1,2}\s+[A-Za-zëé]+\s+\d{4}(?:\s+\d{1,2}[:.]\d{2})?(?:\s*uur)?)\s+Sluiting inschrijftermijn coaches/i,
  );
  if (coachMatch) {
    coachDeadlineAt = parseDutchDateTime(coachMatch[1]!);
  }

  return { participantDeadlineAt, coachDeadlineAt };
}

export function extractNominationUrlsFromDetailHtml(html: string): string[] {
  const urls = new Set<string>();
  const pattern = /href=["']([^"']*\/t\/[^"'#]+\/?)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const href = match[1]!;
    if (/register/i.test(href)) continue;
    urls.add(absoluteKnkfUrl(href));
  }
  return [...urls];
}

export function parseNominationLifters(html: string): KnkfNominationLifter[] {
  const lifters: KnkfNominationLifter[] = [];
  const seen = new Set<string>();
  const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowPattern.exec(html)) !== null) {
    const rowHtml = rowMatch[1]!;
    if (!rowHtml.includes("<td")) continue;

    const cells = [...rowHtml.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(
      (m) => stripHtml(m[1] || ""),
    );

    // Nomination tables: Klasse | Categorie | Naam | Club | SQ | BP | DL | TOT
    if (cells.length < 4) continue;
    const className = cells[0] || "";
    const category = cells[1] || "";
    const name = cells[2] || "";
    const club = cells[3] || "";

    if (!name || /^(naam|name|deelnemer)$/i.test(name)) continue;
    // Skip coach-table rows (Deelnemer | Coach) — only 2 meaningful cols usually,
    // but if they land here require a kg-like class or numeric attempts.
    const looksLikeWeightClass = /\d/.test(className) || /kg/i.test(className);
    if (!looksLikeWeightClass && cells.length < 6) continue;

    const key = normalizeKnkfPersonName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    lifters.push({ name, club, className, category });
  }

  return lifters;
}

export function parseRegisteredCoaches(html: string): Map<string, string> {
  const map = new Map<string, string>();
  const sectionMatch = html.match(
    /Wedstrijdcoaches[\s\S]*?<table[\s\S]*?<\/table>/i,
  );
  if (!sectionMatch) return map;

  const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowPattern.exec(sectionMatch[0]!)) !== null) {
    const cells = [
      ...rowMatch[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi),
    ].map((m) => stripHtml(m[1] || ""));
    if (cells.length < 2) continue;
    const athleteName = cells[0] || "";
    const coachName = cells[1] || "";
    if (!athleteName || !coachName) continue;
    if (/^(deelnemer|naam|athlete)$/i.test(athleteName)) continue;
    if (/^coach$/i.test(coachName)) continue;
    map.set(normalizeKnkfPersonName(athleteName), coachName);
  }
  return map;
}

/**
 * Coach already listed on the Wedstrijdcoaches table for one of `names`.
 * Exact normalized key wins. Otherwise a single pairwise match (reversed
 * order, compact spelling, or a unique prefix) also counts. Shared first
 * names do not, so another "Jelle" on the start list cannot hide or invent
 * Jelle Bouwsema's registration.
 */
export function findRegisteredMeetCoach(
  registeredCoachByAthlete: Map<string, string>,
  ...names: Array<string | null | undefined>
): string | null {
  if (registeredCoachByAthlete.size === 0) return null;
  const listed = [...registeredCoachByAthlete.keys()];

  for (const name of names) {
    if (!name?.trim()) continue;
    const normalized = normalizeKnkfPersonName(name);
    if (normalized) {
      const exact = registeredCoachByAthlete.get(normalized);
      if (exact) return exact;
    }

    const pairwise = listed.filter((key) => knkfNamesMatch(name, key));
    if (pairwise.length !== 1) continue;
    const coach = registeredCoachByAthlete.get(pairwise[0]!);
    if (coach) return coach;
  }

  return null;
}

export function parseKnkfNominationHtml(
  html: string,
  url: string,
): KnkfNominationPage {
  const titleMatch = html.match(/<h3[^>]*class=["'][^"']*text-muted[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i)
    || html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtml(titleMatch[1]!) : url;
  const deadlines = extractNominationDeadlines(html);

  return {
    url,
    title,
    lifters: parseNominationLifters(html),
    registeredCoachByAthlete: parseRegisteredCoaches(html),
    participantDeadlineAt: deadlines.participantDeadlineAt,
    coachDeadlineAt: deadlines.coachDeadlineAt,
  };
}

export async function fetchKnkfNominationPage(
  url: string,
): Promise<KnkfNominationPage> {
  const html = await fetchKnkfHtml(url);
  return parseKnkfNominationHtml(html, url);
}

export async function discoverNominationUrlsForEvent(
  event: KnkfCalendarEvent,
): Promise<string[]> {
  if (!event.detailPath) return [];

  const path = event.detailPath.startsWith("/")
    ? event.detailPath
    : `/${event.detailPath}`;
  const candidates = [
    `${KNKF_ORIGIN}${path}`,
    `${KNKF_WWW_ORIGIN}${path}`,
  ];

  for (const detailUrl of candidates) {
    try {
      const html = await fetchKnkfHtml(detailUrl);
      const urls = extractNominationUrlsFromDetailHtml(html);
      if (urls.length > 0) return urls;
    } catch {
      // try next host
    }
  }

  return [];
}

function todayDateString() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function competitionKey(naam: string, startDate: string) {
  return `${naam.trim().toLowerCase()}|${startDate}`;
}

/**
 * Keep coach-registration todos visible until the meet has ended.
 * `coachDeadlineAt` is used as due date (overdue after deadline); KNKF may still
 * accept late coach registrations, and coaches need the reminder until the meet.
 */
function isMeetStillRelevant(meetEndDate: string) {
  const endMs = new Date(`${meetEndDate}T23:59:59+01:00`).getTime();
  if (Number.isNaN(endMs)) return false;
  return Date.now() <= endMs;
}

type DesiredCoachTodo = {
  coachId: string;
  athleteId: string;
  athleteName: string;
  competitionId: string;
  competitionName: string;
  dueAt: string | null;
  autoKey: string;
  title: string;
};

async function syncCoachRegistrationTodos(
  supabase: SupabaseClient,
  desired: DesiredCoachTodo[],
): Promise<{ upserted: number; removed: number }> {
  const { data: existingAll } = await supabase
    .from("coach_todos")
    .select("id, coach_id, auto_key, title, athlete_id, due_at")
    .eq("kind", KNKF_COACH_REG_TODO_KIND)
    .not("auto_key", "is", null);

  const existingByKey = new Map<
    string,
    {
      id: string;
      coach_id: string;
      auto_key: string | null;
      title: string | null;
      athlete_id: string | null;
      due_at: string | null;
    }
  >();
  for (const row of existingAll || []) {
    if (row.auto_key) {
      existingByKey.set(row.auto_key as string, row as {
        id: string;
        coach_id: string;
        auto_key: string | null;
        title: string | null;
        athlete_id: string | null;
        due_at: string | null;
      });
    }
  }

  let upserted = 0;
  let removed = 0;
  const writes: Array<PromiseLike<unknown>> = [];
  const keepKeys = new Set<string>();

  for (const item of desired) {
    keepKeys.add(item.autoKey);
    const existingRow = existingByKey.get(item.autoKey);
    if (existingRow) {
      const needsUpdate =
        existingRow.title !== item.title ||
        existingRow.athlete_id !== item.athleteId ||
        (existingRow.due_at || null) !== item.dueAt ||
        existingRow.coach_id !== item.coachId;
      if (needsUpdate) {
        writes.push(
          supabase
            .from("coach_todos")
            .update({
              title: item.title,
              athlete_id: item.athleteId,
              coach_id: item.coachId,
              due_at: item.dueAt,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existingRow.id),
        );
        upserted += 1;
      }
    } else {
      writes.push(
        supabase.from("coach_todos").insert({
          coach_id: item.coachId,
          title: item.title,
          athlete_id: item.athleteId,
          auto_key: item.autoKey,
          kind: KNKF_COACH_REG_TODO_KIND,
          due_at: item.dueAt,
        }),
      );
      upserted += 1;
    }
  }

  for (const [autoKey, row] of existingByKey) {
    if (keepKeys.has(autoKey)) continue;
    writes.push(supabase.from("coach_todos").delete().eq("id", row.id));
    removed += 1;
  }

  if (writes.length > 0) {
    await Promise.all(writes);
  }

  return { upserted, removed };
}

/**
 * For competitions whose nomination pages all scraped successfully, drop
 * athlete_competitions rows that are not in the desired link set.
 */
async function removeStaleAthleteCompetitionLinks(
  supabase: SupabaseClient,
  competitionIds: string[],
  desired: Array<{ athlete_id: string; competition_id: string }>,
): Promise<number> {
  if (competitionIds.length === 0) return 0;

  const desiredByCompetition = new Map<string, Set<string>>();
  for (const id of competitionIds) desiredByCompetition.set(id, new Set());
  for (const row of desired) {
    const keep = desiredByCompetition.get(row.competition_id);
    if (keep) keep.add(row.athlete_id);
  }

  const existing: Array<{
    id: string;
    athlete_id: string;
    competition_id: string;
  }> = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("athlete_competitions")
      .select("id, athlete_id, competition_id")
      .in("competition_id", competitionIds)
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(
        `Atleet-wedstrijd links laden mislukt: ${error.message}`,
      );
    }

    const rows = (data || []) as Array<{
      id: string;
      athlete_id: string;
      competition_id: string;
    }>;
    existing.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }

  const staleIds = existing
    .filter((row) => {
      const keep = desiredByCompetition.get(row.competition_id);
      return !keep || !keep.has(row.athlete_id);
    })
    .map((row) => row.id);

  let removed = 0;
  const chunkSize = 100;
  for (let index = 0; index < staleIds.length; index += chunkSize) {
    const chunk = staleIds.slice(index, index + chunkSize);
    const { error } = await supabase
      .from("athlete_competitions")
      .delete()
      .in("id", chunk);
    if (error) {
      throw new Error(
        `Verouderde atleet-wedstrijd links verwijderen mislukt: ${error.message}`,
      );
    }
    removed += chunk.length;
  }

  return removed;
}

export async function syncKnkfNominationsToSupabase(
  supabase: SupabaseClient,
  events: KnkfCalendarEvent[],
): Promise<KnkfNominationsSyncResult> {
  const result: KnkfNominationsSyncResult = {
    meetsScraped: 0,
    nominationsParsed: 0,
    linked: 0,
    alreadyLinked: 0,
    unmatched: 0,
    ambiguous: 0,
    coachTodosUpserted: 0,
    coachTodosRemoved: 0,
    linksRemoved: 0,
    errors: [],
  };

  const today = todayDateString();
  const upcomingEvents = events.filter(
    (event) => event.end_date >= today && Boolean(event.detailPath),
  );

  if (upcomingEvents.length === 0) {
    // Still clean stale coach-reg todos when no upcoming nomination meets.
    const cleanup = await syncCoachRegistrationTodos(supabase, []);
    result.coachTodosRemoved = cleanup.removed;
    return result;
  }

  const { data: athletesData, error: athletesError } = await supabase
    .from("profiles")
    .select("id, full_name, coach_id")
    .eq("role", "atleet")
    .is("archived_at", null);

  if (athletesError) {
    throw new Error(`Atleten laden mislukt: ${athletesError.message}`);
  }

  const athletes = (athletesData || []) as NamedAthlete[];

  // Prefer full club-portal names for nomination matching when uniquely linked.
  // Conservatively upgrade profiles.full_name only when the club name clearly
  // extends the app name (e.g. "Omar" → "Omar Zatouni").
  if (isKnkfClubPortalConfigured()) {
    try {
      const club = await fetchKnkfClubMembers();
      for (const athlete of athletes) {
        const appName = athlete.full_name?.trim() || "";
        if (!appName) continue;

        const member = findUniqueClubMemberMatch(appName, club.members);
        if (!member) continue;

        const reverseMatch = findUniqueAthleteNameMatch(member.name, athletes);
        if (!reverseMatch || reverseMatch.id !== athlete.id) {
          continue;
        }

        const clubFullName = member.name.trim();

        // In-memory: always use the fuller club name for nomination matching.
        if (
          normalizeKnkfPersonName(clubFullName).length >=
          normalizeKnkfPersonName(appName).length
        ) {
          athlete.full_name = clubFullName;
        }

        if (!isClubNameUpgrade(appName, clubFullName)) continue;

        const { error: renameError } = await supabase
          .from("profiles")
          .update({ full_name: clubFullName })
          .eq("id", athlete.id);
        if (renameError) {
          console.warn(
            `KNKF naam-upgrade overgeslagen (${athlete.id}):`,
            renameError.message,
          );
        }
      }
    } catch (error) {
      console.warn(
        "KNKF clubleden niet beschikbaar voor naam-matching:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  const startDates = [...new Set(upcomingEvents.map((e) => e.start_date))];
  const { data: competitionsData, error: competitionsError } = await supabase
    .from("wedstrijden")
    .select("id, naam, start_date, end_date")
    .in("start_date", startDates);

  if (competitionsError) {
    throw new Error(`Wedstrijden laden mislukt: ${competitionsError.message}`);
  }

  const competitionByKey = new Map(
    (competitionsData || []).map((row) => [
      competitionKey(String(row.naam), String(row.start_date)),
      row as {
        id: string;
        naam: string;
        start_date: string;
        end_date: string;
      },
    ]),
  );

  const desiredTodos: DesiredCoachTodo[] = [];
  const linkRows: Array<{ athlete_id: string; competition_id: string }> = [];
  const linkKeys = new Set<string>();
  const fullyScrapedCompetitionIds = new Set<string>();
  const competitionsWithFailedNominationPage = new Set<string>();

  for (const event of upcomingEvents) {
    let nominationUrls: string[] = [];
    try {
      nominationUrls = await discoverNominationUrlsForEvent(event);
    } catch (error) {
      result.errors.push(
        error instanceof Error ? error.message : `Nominatie-URL’s mislukt voor ${event.naam}`,
      );
      continue;
    }

    if (nominationUrls.length === 0) continue;

    const competition = competitionByKey.get(
      competitionKey(event.naam, event.start_date),
    );
    if (!competition) {
      result.errors.push(
        `Geen wedstrijd in app voor ${event.naam} (${event.start_date}).`,
      );
      continue;
    }

    const pages: KnkfNominationPage[] = [];
    for (const url of nominationUrls) {
      try {
        const page = await fetchKnkfNominationPage(url);
        pages.push(page);
        result.meetsScraped += 1;
        result.nominationsParsed += page.lifters.length;
      } catch (error) {
        result.errors.push(
          error instanceof Error
            ? error.message
            : `Nominatiepagina mislukt: ${url}`,
        );
      }
    }

    if (pages.length === 0) {
      competitionsWithFailedNominationPage.add(competition.id);
      fullyScrapedCompetitionIds.delete(competition.id);
      continue;
    }

    // Only drop stale athlete links when every nomination page for this meet
    // was scraped. A failed page must not wipe the competition.
    if (pages.length !== nominationUrls.length) {
      competitionsWithFailedNominationPage.add(competition.id);
      fullyScrapedCompetitionIds.delete(competition.id);
    } else if (!competitionsWithFailedNominationPage.has(competition.id)) {
      fullyScrapedCompetitionIds.add(competition.id);
    }

    const registeredCoachByAthlete = new Map<string, string>();
    for (const page of pages) {
      for (const [key, coach] of page.registeredCoachByAthlete) {
        registeredCoachByAthlete.set(key, coach);
      }
    }

    const coachDeadlineAt =
      pages.map((p) => p.coachDeadlineAt).find(Boolean) || null;
    const meetRelevant = isMeetStillRelevant(
      competition.end_date || competition.start_date,
    );

    // Unique lifters across classic/equipped nomination pages
    const lifterByNorm = new Map<string, KnkfNominationLifter>();
    for (const page of pages) {
      for (const lifter of page.lifters) {
        const key = normalizeKnkfPersonName(lifter.name);
        if (!lifterByNorm.has(key)) lifterByNorm.set(key, lifter);
      }
    }

    const meetCoachAthleteIds = new Set<string>();
    const todoByAthleteId = new Map<string, DesiredCoachTodo>();

    for (const lifter of lifterByNorm.values()) {
      // Full roster. A one-athlete pool makes unique-first-name and prefix
      // rules succeed for every loose hit.
      const unique = findUniqueAthleteNameMatch(lifter.name, athletes);

      if (!unique) {
        const pairwiseCount = athletes.filter((athlete) =>
          knkfNamesMatch(lifter.name, athlete.full_name || ""),
        ).length;
        if (pairwiseCount > 1) result.ambiguous += 1;
        else result.unmatched += 1;
        continue;
      }

      const linkKey = `${unique.id}|${competition.id}`;
      if (!linkKeys.has(linkKey)) {
        linkKeys.add(linkKey);
        linkRows.push({
          athlete_id: unique.id,
          competition_id: competition.id,
        });
      }

      // Wedstrijdcoaches row for this lifter or the profile name means the
      // meet coach is already registered. Another lifter that loosely matches
      // the same athlete must not recreate the todo.
      const alreadyHasKnkfCoach = Boolean(
        findRegisteredMeetCoach(
          registeredCoachByAthlete,
          lifter.name,
          unique.full_name,
        ),
      );

      if (alreadyHasKnkfCoach) {
        meetCoachAthleteIds.add(unique.id);
        todoByAthleteId.delete(unique.id);
        continue;
      }

      if (
        meetRelevant &&
        unique.coach_id &&
        !meetCoachAthleteIds.has(unique.id) &&
        !todoByAthleteId.has(unique.id)
      ) {
        todoByAthleteId.set(unique.id, {
          coachId: unique.coach_id,
          athleteId: unique.id,
          athleteName: unique.full_name || lifter.name,
          competitionId: competition.id,
          competitionName: competition.naam,
          dueAt: coachDeadlineAt,
          autoKey: knkfCoachRegAutoKey(unique.id, competition.id),
          title: `Coach inschrijven: ${unique.full_name || lifter.name} · ${competition.naam}`,
        });
      }
    }

    for (const todo of todoByAthleteId.values()) {
      if (meetCoachAthleteIds.has(todo.athleteId)) continue;
      desiredTodos.push(todo);
    }
  }

  // Link athletes ↔ competitions (idempotent via unique constraint)
  if (linkRows.length > 0) {
    const athleteIds = [...new Set(linkRows.map((r) => r.athlete_id))];
    const competitionIds = [...new Set(linkRows.map((r) => r.competition_id))];

    const { data: existingLinks } = await supabase
      .from("athlete_competitions")
      .select("athlete_id, competition_id")
      .in("athlete_id", athleteIds)
      .in("competition_id", competitionIds);

    const existingSet = new Set(
      (existingLinks || []).map(
        (row) => `${row.athlete_id}|${row.competition_id}`,
      ),
    );

    const toInsert = linkRows.filter(
      (row) => !existingSet.has(`${row.athlete_id}|${row.competition_id}`),
    );
    result.alreadyLinked = linkRows.length - toInsert.length;

    if (toInsert.length > 0) {
      const { error: insertError } = await supabase
        .from("athlete_competitions")
        .insert(toInsert);
      if (insertError) {
        throw new Error(
          `Atleet-wedstrijd koppelen mislukt: ${insertError.message}`,
        );
      }
      result.linked = toInsert.length;
    }
  }

  result.linksRemoved = await removeStaleAthleteCompetitionLinks(
    supabase,
    [...fullyScrapedCompetitionIds],
    linkRows,
  );

  const todoResult = await syncCoachRegistrationTodos(supabase, desiredTodos);
  result.coachTodosUpserted = todoResult.upserted;
  result.coachTodosRemoved = todoResult.removed;

  return result;
}
