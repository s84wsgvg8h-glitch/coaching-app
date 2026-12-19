import type { Session } from "@supabase/supabase-js";
import { isCoachLikeRole } from "@/lib/authRoles";

const STORAGE_KEY = "lc-henk-account-pair-v1";

export type StoredAccountSession = {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  accessToken: string;
  refreshToken: string;
};

export type HenkAccountPair = {
  athlete: StoredAccountSession | null;
  coach: StoredAccountSession | null;
};

export function isHenkVisserAccount(input: {
  fullName?: string | null;
  email?: string | null;
}) {
  const name = (input.fullName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const email = (input.email || "").trim().toLowerCase();
  return name === "henk visser" || email === "henk@henk.com";
}

export function readHenkAccountPair(): HenkAccountPair {
  if (typeof window === "undefined") {
    return { athlete: null, coach: null };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { athlete: null, coach: null };
    const parsed = JSON.parse(raw) as Partial<HenkAccountPair>;
    return {
      athlete: isStoredSession(parsed.athlete) ? parsed.athlete : null,
      coach: isStoredSession(parsed.coach) ? parsed.coach : null,
    };
  } catch {
    return { athlete: null, coach: null };
  }
}

export function writeHenkAccountPair(pair: HenkAccountPair) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pair));
  window.dispatchEvent(new Event("lc-henk-account-pair"));
}

export function sessionFromAuth(
  session: Session,
  profile: { full_name?: string | null; role?: string | null },
): StoredAccountSession | null {
  const refreshToken = session.refresh_token;
  const accessToken = session.access_token;
  const userId = session.user.id;
  const role = profile.role || "";
  if (!refreshToken || !accessToken || !userId || !role) return null;

  return {
    userId,
    email: session.user.email || "",
    fullName: profile.full_name || "",
    role,
    accessToken,
    refreshToken,
  };
}

export function canShowHenkAccountSwitch(
  input: {
    userId?: string | null;
    fullName?: string | null;
    email?: string | null;
    role?: string | null;
  },
  pair: HenkAccountPair = { athlete: null, coach: null },
) {
  if (!input.userId || !input.role) return false;
  if (input.role === "atleet" && isHenkVisserAccount(input)) return true;

  if (!isCoachLikeRole(input.role)) return false;
  return (
    pair.coach?.userId === input.userId &&
    Boolean(pair.athlete && isHenkVisserAccount(pair.athlete))
  );
}

export function targetForRole(role: string | null | undefined): "coach" | "atleet" {
  return isCoachLikeRole(role) ? "atleet" : "coach";
}

export function acceptsSwitchedAccount(
  target: "coach" | "atleet",
  account: { fullName?: string | null; email?: string | null; role?: string | null },
) {
  if (target === "atleet") {
    return account.role === "atleet" && isHenkVisserAccount(account);
  }
  return isCoachLikeRole(account.role);
}

function isStoredSession(value: unknown): value is StoredAccountSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<StoredAccountSession>;
  return Boolean(
    session.userId &&
      session.role &&
      session.accessToken &&
      session.refreshToken,
  );
}
