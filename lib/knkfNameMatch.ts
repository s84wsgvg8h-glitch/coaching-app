/**
 * Conservative KNKF ↔ app name matching.
 *
 * Rules:
 * - Normalize: NFD accents stripped, lowercased, non-alphanumeric → spaces, trimmed
 * - Primary: exact normalized full-name equality
 * - Secondary: exact match on reversed first/last token order (e.g. "Meijer Daan" ↔ "Daan Meijer")
 * - Extension: shorter name is a strict prefix of the longer (e.g. "Omar" ↔ "Omar Zatouni")
 *   only when that shorter token sequence is unique among candidates
 * - Compact: equal when spaces are removed (e.g. "Renzomawloud" ↔ "Renzo Mawloud")
 * - Unique first name: when first tokens match and that first name is unique in the
 *   candidate pool, treat as same person (e.g. "Damaris Elisa" ↔ "Damaris Van Marum")
 * - No fuzzy / nickname matching beyond the rules above
 */

export function normalizeKnkfPersonName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function nameTokens(value: string) {
  return normalizeKnkfPersonName(value).split(/\s+/).filter(Boolean);
}

/** Spaces stripped after normalization — for "Renzomawloud" ↔ "Renzo Mawloud". */
export function compactKnkfPersonName(value: string) {
  return normalizeKnkfPersonName(value).replace(/\s+/g, "");
}

export function firstNameToken(value: string) {
  return nameTokens(value)[0] || "";
}

export function reverseNameOrder(normalized: string) {
  const parts = normalized.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts[parts.length - 1]} ${parts.slice(0, -1).join(" ")}`.trim();
}

/** True when `shorter` tokens are an exact leading prefix of `longer` tokens. */
export function isNameTokenPrefix(shorter: string, longer: string) {
  const shortTokens = nameTokens(shorter);
  const longTokens = nameTokens(longer);
  if (shortTokens.length === 0 || longTokens.length <= shortTokens.length) {
    return false;
  }
  return shortTokens.every((token, index) => token === longTokens[index]);
}

export function knkfNamesMatch(a: string, b: string) {
  const left = normalizeKnkfPersonName(a);
  const right = normalizeKnkfPersonName(b);
  if (!left || !right) return false;
  if (left === right) return true;

  const leftReversed = reverseNameOrder(left);
  const rightReversed = reverseNameOrder(right);
  if (leftReversed && leftReversed === right) return true;
  if (rightReversed && rightReversed === left) return true;

  // Compact equality: "Renzomawloud" ↔ "Renzo Mawloud"
  const leftCompact = compactKnkfPersonName(a);
  const rightCompact = compactKnkfPersonName(b);
  if (leftCompact && rightCompact && leftCompact === rightCompact) {
    return true;
  }

  // Prefix extension: "Omar" ↔ "Omar Zatouni", or "Omar Z" ↔ "Omar Zatouni"
  if (isNameTokenPrefix(left, right) || isNameTokenPrefix(right, left)) {
    return true;
  }

  return false;
}

/**
 * Club portal name is a safe upgrade for the app name when it clearly extends it
 * (more tokens / longer), matches compactly with different spacing, or shares a
 * first name with different remaining tokens (caller must already enforce
 * unique both-ways matching).
 */
export function isClubNameUpgrade(appName: string, clubName: string) {
  const app = normalizeKnkfPersonName(appName);
  const club = normalizeKnkfPersonName(clubName);
  if (!app || !club) return false;
  if (app === club) return false;

  const appTokens = nameTokens(appName);
  const clubTokens = nameTokens(clubName);

  if (isNameTokenPrefix(appName, clubName) && clubTokens.length > appTokens.length) {
    return true;
  }

  // Exact match ignoring order, but club spelling is longer (e.g. middle name)
  if (
    (reverseNameOrder(app) === club || reverseNameOrder(club) === app) &&
    club.length > app.length
  ) {
    return true;
  }

  // Compact match with different spacing → prefer club portal spelling
  if (compactKnkfPersonName(appName) === compactKnkfPersonName(clubName)) {
    return true;
  }

  // Shared first token, different remainder — club is authoritative after
  // unique both-ways matching (e.g. "Damaris Elisa" → "Damaris Van Marum").
  const appFirst = firstNameToken(appName);
  const clubFirst = firstNameToken(clubName);
  if (appFirst && clubFirst && appFirst === clubFirst) {
    return true;
  }

  return false;
}

export type NamedAthlete = {
  id: string;
  full_name: string | null;
  coach_id?: string | null;
  lidnummer?: string | null;
  geboortedatum?: string | null;
};

/**
 * Candidates whose first name equals `queryName`'s first name, only when that
 * first name appears exactly once in the pool (conservative for Lara/Kian/etc.).
 */
function uniqueFirstNameMatches<T>(
  queryName: string,
  items: T[],
  getName: (item: T) => string,
): T[] {
  const queryFirst = firstNameToken(queryName);
  if (!queryFirst) return [];

  const firstCounts = new Map<string, number>();
  for (const item of items) {
    const first = firstNameToken(getName(item));
    if (!first) continue;
    firstCounts.set(first, (firstCounts.get(first) || 0) + 1);
  }

  if ((firstCounts.get(queryFirst) || 0) !== 1) return [];

  return items.filter((item) => firstNameToken(getName(item)) === queryFirst);
}

/**
 * Returns the single athlete that uniquely matches `nominationName`, or null
 * when zero or multiple athletes match (conservative).
 */
export function findUniqueAthleteNameMatch(
  nominationName: string,
  athletes: NamedAthlete[],
): NamedAthlete | null {
  const matches = athletes.filter((athlete) =>
    knkfNamesMatch(nominationName, athlete.full_name || ""),
  );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) return null;

  const firstMatches = uniqueFirstNameMatches(
    nominationName,
    athletes,
    (athlete) => athlete.full_name || "",
  );
  if (firstMatches.length === 1) return firstMatches[0]!;
  return null;
}

/**
 * Prefer the longer club-portal name when matching athletes ↔ clubleden.
 * Returns the single unique match, or null when ambiguous / none.
 *
 * Matching order:
 * 1. Pairwise knkfNamesMatch (exact / reverse / compact / prefix)
 * 2. Unique first-name among clubleden (e.g. only one "Damaris")
 */
export function findUniqueClubMemberMatch<T extends { name: string }>(
  athleteName: string,
  members: T[],
): T | null {
  const matches = members.filter((member) =>
    knkfNamesMatch(athleteName, member.name),
  );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) return null;

  const firstMatches = uniqueFirstNameMatches(
    athleteName,
    members,
    (member) => member.name,
  );
  if (firstMatches.length === 1) return firstMatches[0]!;
  return null;
}

export function lastNameToken(value: string) {
  const tokens = nameTokens(value);
  return tokens[tokens.length - 1] || "";
}

/** Levenshtein distance for short given-name comparison. */
export function editDistance(a: string, b: string) {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  const rows = left.length + 1;
  const cols = right.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 0),
  );

  for (let i = 0; i < rows; i += 1) matrix[i]![0] = i;
  for (let j = 0; j < cols; j += 1) matrix[0]![j] = j;

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      );
    }
  }

  return matrix[left.length]![right.length]!;
}

/** Known diminutive / spelling pairs (normalized, no accents). */
const FIRST_NAME_ALIASES: ReadonlyArray<ReadonlySet<string>> = [
  new Set(["bartek", "bartosz", "bart"]),
  new Set(["alexander", "alex", "sander"]),
  new Set(["nicholas", "nicolas", "nick", "nico"]),
  new Set(["william", "willem", "will", "liam"]),
  new Set(["michael", "micha", "michiel", "mike"]),
  new Set(["jonathan", "johnathan", "jon", "john"]),
  new Set(["christopher", "chris", "kristoffer"]),
  new Set(["joseph", "josef", "joe", "joey"]),
  new Set(["thomas", "tom", "tommy"]),
  new Set(["robert", "rob", "bobby", "bob"]),
  new Set(["richard", "rick", "rik"]),
  new Set(["benjamin", "ben", "benny"]),
  new Set(["samuel", "sam"]),
  new Set(["daniel", "dani", "danny"]),
  new Set(["matthew", "matt", "matthijs", "mathijs"]),
  new Set(["david", "dave"]),
  new Set(["james", "jamie", "jim"]),
  new Set(["stefan", "stephan", "stephen", "steven"]),
  new Set(["lukas", "lucas", "luke"]),
  new Set(["sebastian", "bas", "sebastiaan"]),
];

function firstNamesAliasMatch(a: string, b: string) {
  if (!a || !b || a === b) return a === b;
  return FIRST_NAME_ALIASES.some((group) => group.has(a) && group.has(b));
}

/**
 * Similar given names: exact, alias/diminutive, shared prefix (≥3), or
 * small edit distance for names of length ≥4.
 */
export function firstNamesSimilar(a: string, b: string) {
  const left = firstNameToken(a);
  const right = firstNameToken(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (firstNamesAliasMatch(left, right)) return true;

  const minLen = Math.min(left.length, right.length);
  if (minLen >= 3) {
    const prefixLen = Math.min(4, minLen);
    if (left.slice(0, prefixLen) === right.slice(0, prefixLen)) return true;
  }

  if (left.length >= 4 && right.length >= 4) {
    const maxDist = Math.max(left.length, right.length) >= 7 ? 2 : 1;
    if (editDistance(left, right) <= maxDist) return true;
  }

  return false;
}

export function lastNamesSimilar(a: string, b: string) {
  const left = lastNameToken(a);
  const right = lastNameToken(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 5 && right.length >= 5) {
    return editDistance(left, right) <= 1;
  }
  return false;
}

/**
 * Fuzzy club-member suggestion when strict matching fails.
 * Requires similar last name + similar first name, and a unique best candidate
 * among the provided members (caller should pass unmatched club members only).
 */
export function findSimilarClubMemberSuggestion<T extends { name: string }>(
  athleteName: string,
  members: T[],
): T | null {
  if (!athleteName.trim() || members.length === 0) return null;
  if (findUniqueClubMemberMatch(athleteName, members)) return null;

  const candidates = members.filter(
    (member) =>
      lastNamesSimilar(athleteName, member.name) &&
      firstNamesSimilar(athleteName, member.name),
  );

  if (candidates.length !== 1) return null;
  return candidates[0]!;
}
