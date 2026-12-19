"use client";

import { useState, useSyncExternalStore } from "react";
import { getRealSupabase } from "@/lib/supabaseClient";
import { clearAuthSessionCache } from "@/lib/authSessionCache";
import { loadAuthenticatedProfile } from "@/lib/profileAuth";
import { useAuth } from "@/components/AuthProvider";
import {
  acceptsSwitchedAccount,
  canShowHenkAccountSwitch,
  readHenkAccountPair,
  sessionFromAuth,
  targetForRole,
  writeHenkAccountPair,
  type HenkAccountPair,
  type StoredAccountSession,
} from "@/lib/henkAccountSwitch";

export default function HenkAccountSwitch() {
  const { userId, email, profile, role } = useAuth();
  const pairRaw = useSyncExternalStore(
    subscribeAccountPair,
    readAccountPairRaw,
    () => "",
  );
  const [open, setOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visible = canShowHenkAccountSwitch(
    {
      userId,
      email,
      fullName: profile?.full_name,
      role,
    },
    pairFromRaw(pairRaw),
  );

  if (!visible) return null;

  const target = targetForRole(role);
  const label = target === "coach" ? "Wissel naar coach" : "Wissel naar atleet";

  async function snapshotCurrent() {
    const client = getRealSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session) return;
    const currentProfile =
      profile?.id === session.user.id
        ? profile
        : await loadAuthenticatedProfile(session.user.id);
    const stored = sessionFromAuth(session, currentProfile || {});
    if (!stored) return;

    const pair = readHenkAccountPair();
    const next = { ...pair };
    if (stored.role === "atleet") next.athlete = stored;
    else next.coach = stored;
    writeHenkAccountPair(next);
  }

  async function restore(stored: StoredAccountSession) {
    const { error: restoreError } = await getRealSupabase().auth.setSession({
      access_token: stored.accessToken,
      refresh_token: stored.refreshToken,
    });
    return !restoreError;
  }

  function forget(slot: "athlete" | "coach") {
    const pair = readHenkAccountPair();
    const next: HenkAccountPair = { ...pair, [slot]: null };
    writeHenkAccountPair(next);
  }

  async function finishSwitch(stored: StoredAccountSession) {
    const switchedProfile = await loadAuthenticatedProfile(stored.userId);
    const account = {
      fullName: switchedProfile?.full_name,
      email: stored.email,
      role: switchedProfile?.role,
    };
    if (!acceptsSwitchedAccount(target, account)) {
      const previous = readHenkAccountPair()[target === "coach" ? "athlete" : "coach"];
      if (previous) await restore(previous);
      setError(
        target === "coach"
          ? "Dat account is geen coachaccount."
          : "Dat account is niet het atleetaccount van Henk Visser.",
      );
      setBusy(false);
      return;
    }

    const {
      data: { session: activeSession },
    } = await getRealSupabase().auth.getSession();
    const pair = readHenkAccountPair();
    const saved = activeSession
      ? sessionFromAuth(activeSession, switchedProfile || {})
      : null;
    if (saved) {
      writeHenkAccountPair({
        ...pair,
        [target === "coach" ? "coach" : "athlete"]: saved,
      });
    }
    clearAuthSessionCache();
    window.location.assign("/dashboard");
  }

  async function switchAccount() {
    setError(null);
    setBusy(true);
    await snapshotCurrent();
    const stored = readHenkAccountPair()[target === "coach" ? "coach" : "athlete"];
    if (stored) {
      const restored = await restore(stored);
      if (restored) {
        await finishSwitch(stored);
        return;
      }
      forget(target === "coach" ? "coach" : "athlete");
    }
    setLoginEmail(stored?.email || (target === "atleet" ? "henk@henk.com" : ""));
    setPassword("");
    setOpen(true);
    setBusy(false);
  }

  async function submitLogin(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    await snapshotCurrent();

    const { data, error: signInError } = await getRealSupabase().auth.signInWithPassword({
      email: loginEmail.trim(),
      password,
    });

    if (signInError || !data.session) {
      setError(signInError?.message || "Inloggen mislukt.");
      setBusy(false);
      return;
    }

    const stored = sessionFromAuth(data.session, { role: target === "coach" ? "coach" : "atleet" });
    if (!stored) {
      setError("Dit account heeft geen geldige sessie.");
      setBusy(false);
      return;
    }
    await finishSwitch({ ...stored, email: data.session.user.email || loginEmail.trim() });
  }

  return (
    <div className="henk-account-switch lg:hidden">
      <button
        type="button"
        onClick={() => void switchAccount()}
        disabled={busy}
        className="app-focus-ring rounded-full border border-app-border bg-app-surface px-3 py-1.5 text-[13px] font-medium text-app-text disabled:opacity-60"
      >
        {busy && !open ? "Wisselen…" : label}
      </button>

      {open ? (
        <form
          onSubmit={(event) => void submitLogin(event)}
          className="mt-2 space-y-2 rounded-2xl border border-app-border bg-app-surface p-3"
        >
          <p className="text-[13px] text-app-muted">
            {target === "coach"
              ? "Log eenmalig in op het coachaccount. Daarna wissel je met één tik."
              : "Log eenmalig in op het atleetaccount van Henk Visser."}
          </p>
          <input
            type="email"
            autoComplete="username"
            value={loginEmail}
            onChange={(event) => setLoginEmail(event.target.value)}
            placeholder="E-mail"
            required
            className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-[14px] text-app-text"
          />
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Wachtwoord"
            required
            className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-[14px] text-app-text"
          />
          {error ? <p className="text-[13px] text-red-400">{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="app-btn-primary">
              {busy ? "Bezig…" : "Wissel"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              className="rounded-full px-3 py-1.5 text-[13px] text-app-muted"
            >
              Annuleer
            </button>
          </div>
        </form>
      ) : error ? (
        <p className="mt-2 text-[13px] text-red-400">{error}</p>
      ) : null}
    </div>
  );
}

function subscribeAccountPair(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("lc-henk-account-pair", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("lc-henk-account-pair", onChange);
  };
}

function readAccountPairRaw() {
  return window.localStorage.getItem("lc-henk-account-pair-v1") || "";
}

function pairFromRaw(raw: string) {
  if (!raw) return { athlete: null, coach: null };
  return readHenkAccountPair();
}
