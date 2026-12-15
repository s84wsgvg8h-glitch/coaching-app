import type { SupabaseClient } from "@supabase/supabase-js";

export type KnkfCalendarEvent = {
  naam: string;
  start_date: string;
  end_date: string;
  /** Relative KNKF kalender detail path, e.g. `/kalender/2026/lichtstad-cup/` */
  detailPath: string | null;
  /** True when the KNKF row shows the "👑 Kwalificatie vereist" badge (not a separate meet). */
  qualificationRequired: boolean;
};

const KNKF_CALENDAR_URL = "https://knkf-sectiepowerliften.nl/kalender/";

/** Matches junk titles created when the kwalificatie badge was parsed as a meet name. */
const QUALIFICATION_BADGE_TITLE_RE =
  /^[\s👑🎖️]*kwalificatie\s*vereist[\s👑🎖️!.]*$/i;

export function isKnkfQualificationBadgeTitle(naam: string): boolean {
  return QUALIFICATION_BADGE_TITLE_RE.test(naam.trim());
}

function parseDateCell(raw: string): { start_date: string; end_date: string } | null {
  const trimmed = raw.trim().replace(/\s+/g, "");
  const rangeMatch = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})(\d{4}-\d{2}-\d{2})$/,
  );

  if (rangeMatch) {
    return {
      start_date: rangeMatch[1]!,
      end_date: rangeMatch[2]!,
    };
  }

  const singleMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (singleMatch) {
    return {
      start_date: singleMatch[1]!,
      end_date: singleMatch[1]!,
    };
  }

  return null;
}

function stripHtml(value: string) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function cellHasQualificationBadge(cellHtml: string): boolean {
  if (/kwalificatie-eisen/i.test(cellHtml)) return true;
  if (/kwalificatie\s*vereist/i.test(stripHtml(cellHtml))) return true;
  return /👑/.test(cellHtml) && /kwalificatie/i.test(cellHtml);
}

/** Remove KNKF "Kwalificatie vereist" badge markup so it is never treated as a meet title. */
function stripQualificationBadgeMarkup(cellHtml: string): string {
  return cellHtml
    .replace(
      /<a[^>]*href=["'][^"']*kwalificatie-eisen[^"']*["'][^>]*>[\s\S]*?<\/a>/gi,
      " ",
    )
    .replace(
      /<span[^>]*class=["'][^"']*label-warning[^"']*["'][^>]*>[\s\S]*?Kwalificatie\s*vereist[\s\S]*?<\/span>/gi,
      " ",
    );
}

function cleanCompetitionName(rawName: string): string {
  const cleaned = rawName
    .replace(/\s*Powerliften[\s\S]*$/i, "")
    .replace(/\s*Deadliften[\s\S]*$/i, "")
    .replace(/\s*Bankdrukken[\s\S]*$/i, "")
    .replace(/\s*👑[\s\S]*$/i, "")
    .replace(/\s*Kwalificatie\s*vereist[\s\S]*$/i, "")
    .trim();

  return cleaned || rawName.trim();
}

function extractCompetitionName(cellHtml: string): string | null {
  const withoutBadge = stripQualificationBadgeMarkup(cellHtml);

  // Prefer the real meet detail link over any other anchors in the cell.
  const detailLinkMatch = withoutBadge.match(
    /<a[^>]*href=["']\/kalender\/\d{4}\/[^"'#]+\/?["'][^>]*>([\s\S]*?)<\/a>/i,
  );
  if (detailLinkMatch) {
    const naam = cleanCompetitionName(stripHtml(detailLinkMatch[1]!));
    if (naam && !isKnkfQualificationBadgeTitle(naam)) return naam;
  }

  // Meets without a detail page: take the title text before labels / notes.
  const beforeBreak = withoutBadge.split(/<br\s*\/?>/i)[0] ?? withoutBadge;
  const withoutOtherLinks = beforeBreak.replace(
    /<a[^>]*>[\s\S]*?<\/a>/gi,
    " ",
  );
  const naam = cleanCompetitionName(stripHtml(withoutOtherLinks));
  if (!naam || isKnkfQualificationBadgeTitle(naam)) return null;
  return naam;
}

function extractDetailPath(cellHtml: string): string | null {
  const match = cellHtml.match(/href=["'](\/kalender\/\d{4}\/[^"'#]+\/?)["']/i);
  if (!match?.[1]) return null;
  const path = match[1];
  if (/\/kalender\/(?:internationaal)?\/?$/i.test(path)) return null;
  return path.endsWith("/") ? path : `${path}/`;
}

export function parseKnkfCalendarHtml(html: string): KnkfCalendarEvent[] {
  const events: KnkfCalendarEvent[] = [];
  const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowPattern.exec(html)) !== null) {
    const rowHtml = rowMatch[1]!;
    if (!rowHtml.includes("<td")) continue;

    const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(
      (match) => match[1]!.trim(),
    );

    if (cells.length < 2) continue;

    const dates = parseDateCell(stripHtml(cells[0]!));
    if (!dates) continue;

    const naam = extractCompetitionName(cells[1]!);
    if (!naam) continue;

    events.push({
      naam,
      start_date: dates.start_date,
      end_date: dates.end_date,
      detailPath: extractDetailPath(cells[1]!),
      qualificationRequired: cellHasQualificationBadge(cells[1]!),
    });
  }

  return events;
}

export async function fetchKnkfCalendarEvents(): Promise<KnkfCalendarEvent[]> {
  const response = await fetch(KNKF_CALENDAR_URL, {
    headers: {
      "User-Agent": "LimitlessCoachingApp/1.0 (+calendar-sync)",
      Accept: "text/html",
    },
    next: { revalidate: 3600 },
  });

  if (!response.ok) {
    throw new Error(`KNKF kalender ophalen mislukt (${response.status}).`);
  }

  const html = await response.text();
  return parseKnkfCalendarHtml(html);
}

export type KnkfSyncResult = {
  fetched: number;
  inserted: number;
  skipped: number;
  deletedJunk: number;
};

/**
 * Removes previously synced fake meets whose title was the KNKF
 * "Kwalificatie vereist" badge rather than a real competition name.
 */
export async function deleteKnkfQualificationBadgeJunk(
  supabase: SupabaseClient,
): Promise<number> {
  const { data: rows, error: selectError } = await supabase
    .from("wedstrijden")
    .select("id, naam");

  if (selectError) {
    throw new Error(selectError.message);
  }

  const junkIds = (rows || [])
    .filter((row) => isKnkfQualificationBadgeTitle(String(row.naam ?? "")))
    .map((row) => row.id as string);

  if (junkIds.length === 0) return 0;

  const { error: deleteError } = await supabase
    .from("wedstrijden")
    .delete()
    .in("id", junkIds);

  if (deleteError) {
    throw new Error(deleteError.message);
  }

  return junkIds.length;
}

export async function syncKnkfEventsToSupabase(
  supabase: SupabaseClient,
  events: KnkfCalendarEvent[],
): Promise<KnkfSyncResult> {
  const deletedJunk = await deleteKnkfQualificationBadgeJunk(supabase);

  const cleanEvents = events.filter(
    (event) => !isKnkfQualificationBadgeTitle(event.naam),
  );

  if (cleanEvents.length === 0) {
    return {
      fetched: events.length,
      inserted: 0,
      skipped: events.length,
      deletedJunk,
    };
  }

  const startDates = [...new Set(cleanEvents.map((event) => event.start_date))];
  const { data: existingRows } = await supabase
    .from("wedstrijden")
    .select("naam, start_date")
    .in("start_date", startDates);

  const existingKeys = new Set(
    (existingRows || []).map(
      (row) => `${row.naam.trim().toLowerCase()}|${row.start_date}`,
    ),
  );

  const toInsert = cleanEvents.filter((event) => {
    const key = `${event.naam.trim().toLowerCase()}|${event.start_date}`;
    return !existingKeys.has(key);
  });

  if (toInsert.length > 0) {
    const { error } = await supabase.from("wedstrijden").insert(
      toInsert.map((event) => ({
        naam: event.naam,
        datum: event.start_date,
        start_date: event.start_date,
        end_date: event.end_date,
      })),
    );

    if (error) {
      throw new Error(error.message);
    }
  }

  return {
    fetched: events.length,
    inserted: toInsert.length,
    skipped: cleanEvents.length - toInsert.length,
    deletedJunk,
  };
}
