import {
  findUniqueAthleteNameMatch,
  knkfNamesMatch,
} from "@/lib/knkfNameMatch";

const KNKF_ORIGIN = "https://knkf-sectiepowerliften.nl";

const AGE_CLASSES = [
  "Sub-Junior",
  "Junior",
  "Open",
  "Master 1",
  "Master 2",
  "Master 3",
  "Master 4",
] as const;

export type KnkfClubMember = {
  name: string;
  membershipType: string | null;
  ageClass: string | null;
  dopingDeelnemen: boolean | null;
  dopingCoachen: boolean | null;
  dopingIncomplete: boolean;
  studentStatus: string | null;
  instagramUrl: string | null;
  /** KNKF bondslidnummer (from club-register member select) or enriched from app. */
  lidnummer: string | null;
  /** ISO date (YYYY-MM-DD) when enriched from a matched Limitless athlete. */
  geboortedatum: string | null;
};

export type KnkfClubMembersResult = {
  clubName: string | null;
  eventTitle: string | null;
  members: KnkfClubMember[];
  fetchedAt: string;
  sourceUrlHost: string;
};

type ClubPortalConfig = {
  eventSlug: string;
  athleteId: string;
  code: string;
};

type AthleteProfileFields = {
  id: string;
  full_name: string | null;
  lidnummer?: string | null;
  geboortedatum?: string | null;
};

let cache: { expiresAt: number; data: KnkfClubMembersResult } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function stripHtml(value: string) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeBasicEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .trim();
}

export function getKnkfClubPortalConfig(): ClubPortalConfig | null {
  const fullUrl = process.env.KNKF_CLUB_PORTAL_URL?.trim();
  if (fullUrl) {
    try {
      const parsed = new URL(fullUrl);
      const athleteId = parsed.searchParams.get("a")?.trim();
      const code = parsed.searchParams.get("code")?.trim();
      const slugMatch = parsed.pathname.match(/\/t\/([^/]+)\//);
      const eventSlug =
        process.env.KNKF_CLUB_PORTAL_EVENT?.trim() || slugMatch?.[1] || null;

      if (athleteId && code && eventSlug) {
        return { eventSlug, athleteId, code };
      }
    } catch {
      // fall through to discrete vars
    }
  }

  const athleteId = process.env.KNKF_CLUB_PORTAL_A?.trim();
  const code = process.env.KNKF_CLUB_PORTAL_CODE?.trim();
  const eventSlug =
    process.env.KNKF_CLUB_PORTAL_EVENT?.trim() || "2026-nk-bp-cl";

  if (!athleteId || !code) return null;

  return { eventSlug, athleteId, code };
}

export function isKnkfClubPortalConfigured() {
  return getKnkfClubPortalConfig() != null;
}

function buildClubMembersUrl(config: ClubPortalConfig) {
  const params = new URLSearchParams({
    a: config.athleteId,
    code: config.code,
  });
  return `${KNKF_ORIGIN}/t/${config.eventSlug}/club-members.php?${params.toString()}`;
}

function buildClubRegisterUrl(config: ClubPortalConfig) {
  const params = new URLSearchParams({
    a: config.athleteId,
    code: config.code,
  });
  return `${KNKF_ORIGIN}/t/${config.eventSlug}/club-register.php?${params.toString()}`;
}

function extractPanelTitle(html: string) {
  const match = html.match(
    /<h3[^>]*class="panel-title"[^>]*>([\s\S]*?)<\/h3>/i,
  );
  return match ? stripHtml(match[1]!) : null;
}

function extractPageTitle(html: string) {
  const match = html.match(/<title>([\s\S]*?)<\/title>/i);
  return match ? stripHtml(match[1]!) : null;
}

function parseAgeClass(text: string): string | null {
  for (const ageClass of AGE_CLASSES) {
    if (new RegExp(`\\b${ageClass.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
      return ageClass;
    }
  }
  return null;
}

function parseMemberLi(liHtml: string): KnkfClubMember | null {
  const nameMatch = liHtml.match(
    /^([\s\S]*?)\((Wedstrijdlid|Coachlid|Beginnerslid|Recreatielid|Lid)\)/i,
  );
  if (!nameMatch) return null;

  const name = stripHtml(nameMatch[1]!).replace(/\s+/g, " ").trim();
  if (!name) return null;

  const membershipType = nameMatch[2]!.trim();

  const igMatch = liHtml.match(
    /href="(https?:\/\/(?:www\.)?instagram\.com\/[^"]+)"/i,
  );
  const instagramUrl = igMatch ? decodeBasicEntities(igMatch[1]!) : null;

  const smallMatch = liHtml.match(/<small>([\s\S]*?)<\/small>/i);
  const smallHtml = smallMatch?.[1] || "";
  const smallText = stripHtml(smallHtml);

  const ageClass = parseAgeClass(smallText);

  const studentMatch = smallHtml.match(
    /Studentenstatus[\s\S]*?(?:<\/a>)?\s*(?:\(ten tijde van wedstrijd\))?:\s*([^<]+)/i,
  );
  const studentStatus = studentMatch
    ? stripHtml(studentMatch[1]!).replace(/\s+/g, " ").trim() || null
    : null;

  const dopingIncomplete =
    /Nog geen verplichte modules behaald/i.test(smallHtml) ||
    /❌/.test(smallHtml);

  const hasDeelnemen = /✅\s*Deelnemen/i.test(smallHtml);
  const hasCoachen = /✅\s*Coachen/i.test(smallHtml);

  let dopingDeelnemen: boolean | null = null;
  let dopingCoachen: boolean | null = null;

  if (/Dopingautoriteit e-learning/i.test(smallHtml)) {
    dopingDeelnemen = hasDeelnemen;
    dopingCoachen = hasCoachen;
  }

  return {
    name,
    membershipType,
    ageClass,
    dopingDeelnemen,
    dopingCoachen,
    dopingIncomplete,
    studentStatus,
    instagramUrl,
    lidnummer: null,
    geboortedatum: null,
  };
}

/** Required doping e-learning still incomplete for this club member. */
export function memberNeedsRequiredDopingModule(member: KnkfClubMember) {
  if (member.dopingIncomplete) return true;

  const membership = (member.membershipType || "").toLowerCase();
  const isCoachOnly = membership.includes("coach");

  if (isCoachOnly) {
    return member.dopingCoachen === false;
  }

  // Wedstrijdlid / Beginnerslid / etc. need Deelnemen when e-learning is present.
  return member.dopingDeelnemen === false;
}

export function parseKnkfClubMembersHtml(html: string): KnkfClubMember[] {
  const olMatch = html.match(/<ol>([\s\S]*?)<\/ol>/i);
  if (!olMatch) return [];

  // Top-level clubleden <li>s contain nested doping <ul><li>…</li></ul>.
  // Match each member block by membership type + trailing </small></li>.
  const items = [
    ...olMatch[1]!.matchAll(
      /<li>((?:(?!<li>).)*?\((?:Wedstrijdlid|Coachlid|Beginnerslid|Recreatielid|Lid)\)[\s\S]*?<\/small>)\s*<\/li>/gi,
    ),
  ];
  const members: KnkfClubMember[] = [];

  for (const item of items) {
    const member = parseMemberLi(item[1] || "");
    if (member) members.push(member);
  }

  return members;
}

/**
 * Bondslidnummers live in club-register.php as <select id="member"> option values
 * (not on club-members.php). Already-registered / filtered members may be absent.
 */
export function parseKnkfClubRegisterLidnummers(
  html: string,
): Map<string, string> {
  const selectMatch = html.match(
    /<select[^>]*\bid=["']member["'][^>]*>([\s\S]*?)<\/select>/i,
  );
  if (!selectMatch) return new Map();

  const byName = new Map<string, string>();
  for (const option of selectMatch[1]!.matchAll(
    /<option\s+value=["'](\d+)["']\s*>([^<]*)<\/option>/gi,
  )) {
    const lidnummer = option[1]!.trim();
    const name = stripHtml(option[2] || "").replace(/\s+/g, " ").trim();
    // Weight-class options are short numerics; member IDs are 5+ digits.
    if (!name || lidnummer.length < 5) continue;
    byName.set(name.toLowerCase(), lidnummer);
  }
  return byName;
}

function resolveLidnummerFromRegister(
  memberName: string,
  lidnummerByName: Map<string, string>,
): string | null {
  const exact = lidnummerByName.get(memberName.toLowerCase());
  if (exact) return exact;

  const matches: string[] = [];
  for (const [name, lidnummer] of lidnummerByName) {
    if (knkfNamesMatch(memberName, name)) matches.push(lidnummer);
  }
  if (matches.length === 1) return matches[0]!;
  return null;
}

export function attachLidnummersFromRegister(
  members: KnkfClubMember[],
  lidnummerByName: Map<string, string>,
): KnkfClubMember[] {
  if (lidnummerByName.size === 0) return members;

  return members.map((member) => ({
    ...member,
    lidnummer:
      member.lidnummer ||
      resolveLidnummerFromRegister(member.name, lidnummerByName),
  }));
}

/** Fill empty lidnummer/geboortedatum from uniquely matched Limitless athletes. */
export function enrichClubMembersWithAthleteProfiles<
  T extends AthleteProfileFields,
>(members: KnkfClubMember[], athletes: T[]): KnkfClubMember[] {
  if (athletes.length === 0) return members;

  return members.map((member) => {
    const athlete = findUniqueAthleteNameMatch(member.name, athletes);
    if (!athlete) return member;

    const appLidnummer = athlete.lidnummer?.trim() || null;
    const appDob = athlete.geboortedatum?.trim() || null;

    return {
      ...member,
      lidnummer: member.lidnummer || appLidnummer,
      geboortedatum: member.geboortedatum || appDob,
    };
  });
}

async function fetchClubPortalHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "LimitlessCoachingApp/1.0 (+club-members)",
      Accept: "text/html",
    },
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error(`Clubportaal ophalen mislukt (${response.status}).`);
  }

  return response.text();
}

export async function fetchKnkfClubMembers(options?: {
  bypassCache?: boolean;
}): Promise<KnkfClubMembersResult> {
  const config = getKnkfClubPortalConfig();
  if (!config) {
    throw new Error(
      "KNKF clubportaal is niet geconfigureerd. Stel KNKF_CLUB_PORTAL_A + KNKF_CLUB_PORTAL_CODE (of KNKF_CLUB_PORTAL_URL) in.",
    );
  }

  const now = Date.now();
  if (!options?.bypassCache && cache && cache.expiresAt > now) {
    return cache.data;
  }

  const membersUrl = buildClubMembersUrl(config);
  const registerUrl = buildClubRegisterUrl(config);

  const [membersHtml, registerHtml] = await Promise.all([
    fetchClubPortalHtml(membersUrl),
    fetchClubPortalHtml(registerUrl).catch(() => ""),
  ]);

  let members = parseKnkfClubMembersHtml(membersHtml);

  if (members.length === 0 && !/Clubleden/i.test(membersHtml)) {
    throw new Error("Clubledenlijst niet gevonden op de clubportaalpagina.");
  }

  if (registerHtml) {
    const lidnummerByName = parseKnkfClubRegisterLidnummers(registerHtml);
    members = attachLidnummersFromRegister(members, lidnummerByName);
  }

  const panelTitle = extractPanelTitle(membersHtml);
  const clubName = panelTitle?.replace(/^Clubleden\s+/i, "").trim() || null;

  const data: KnkfClubMembersResult = {
    clubName,
    eventTitle: extractPageTitle(membersHtml),
    members,
    fetchedAt: new Date().toISOString(),
    sourceUrlHost: new URL(membersUrl).host,
  };

  cache = { expiresAt: now + CACHE_TTL_MS, data };
  return data;
}
