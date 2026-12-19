const RETURN_KEY = "athlete-profile-return";

const PROFILE_SECTION_TITLE_KEYS: Record<string, string> = {
  account: "profile.account",
  subscription: "profile.subscription",
  maxes: "profile.maxes",
  athlete: "profile.athleteDetails",
  intake: "profile.intake",
  injuries: "profile.injuries",
  preferences: "profile.preferences",
  settings: "profile.settings",
};

export function saveAthleteProfileReturn(path: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(RETURN_KEY, path);
}

export function getAthleteProfileReturn() {
  if (typeof window === "undefined") return "/dashboard";
  return sessionStorage.getItem(RETURN_KEY) || "/dashboard";
}

export function isProfileOpen(pathname: string) {
  return pathname === "/profile" || pathname.startsWith("/profile?");
}

export function isAthleteProfileOpen(pathname: string) {
  return isProfileOpen(pathname);
}

/** Active profile tab label for the shell topbar (Account, Abonnement, …). */
export function getProfileSectionTitle(
  sectionId: string | null | undefined,
  t: (key: string) => string,
) {
  const key =
    PROFILE_SECTION_TITLE_KEYS[sectionId || "account"] || "profile.title";
  return t(key);
}

export const saveProfileReturn = saveAthleteProfileReturn;
export const getProfileReturn = getAthleteProfileReturn;



