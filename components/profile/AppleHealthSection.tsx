"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import {
  connectAppleHealth,
  disconnectAppleHealth,
  getAppleHealthAvailability,
  syncAppleHealthSteps,
  type AppleHealthAvailability,
} from "@/lib/appleHealth";
import {
  formatSteps,
  loadAppleHealthPreference,
  loadAthleteDailySteps,
  type AppleHealthPreference,
  type AthleteDailyStepRow,
} from "@/lib/athleteSteps";
import { useLocale } from "@/components/LocaleProvider";

type AppleHealthSectionProps = {
  athleteId: string;
  /** When true, only show stored steps (coach view) — no connect controls. */
  readOnly?: boolean;
};

function formatDayLabel(day: string, locale: string): string {
  const date = new Date(`${day}T12:00:00`);
  return date.toLocaleDateString(locale === "en" ? "en-GB" : "nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function AppleHealthSection({
  athleteId,
  readOnly = false,
}: AppleHealthSectionProps) {
  const { t, locale } = useLocale();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [availability, setAvailability] = useState<AppleHealthAvailability | null>(
    null,
  );
  const [preference, setPreference] = useState<AppleHealthPreference>({
    connected: false,
    connected_at: null,
    last_synced_at: null,
  });
  const [steps, setSteps] = useState<AthleteDailyStepRow[]>([]);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const [pref, rows, avail] = await Promise.all([
      loadAppleHealthPreference(athleteId),
      loadAthleteDailySteps(athleteId, 7),
      readOnly ? Promise.resolve(null) : getAppleHealthAvailability(),
    ]);
    setPreference(pref);
    setSteps(rows);
    if (avail) setAvailability(avail);
    setLoading(false);
  }, [athleteId, readOnly]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  async function handleConnect() {
    setBusy(true);
    setMessage("");
    const { error } = await connectAppleHealth(athleteId);
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(t("profile.appleHealthConnected"));
    await refresh();
  }

  async function handleDisconnect() {
    setBusy(true);
    setMessage("");
    const { error } = await disconnectAppleHealth(athleteId);
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(t("profile.appleHealthDisconnected"));
    await refresh();
  }

  async function handleSync() {
    setBusy(true);
    setMessage("");
    const { error } = await syncAppleHealthSteps(athleteId);
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(t("profile.appleHealthSynced"));
    await refresh();
  }

  if (loading) {
    return <p className="text-sm text-app-muted">{t("common.loading")}</p>;
  }

  const today = steps[0];
  const canUseNative = Boolean(availability?.available);
  const isConnected = preference.connected;
  const showEmptyCoach =
    readOnly && !isConnected && steps.length === 0;

  if (showEmptyCoach) {
    return (
      <div className="profile-pref-card">
        <p className="profile-pref-card-title">{t("profile.appleHealth")}</p>
        <p className="profile-pref-card-desc">{t("profile.appleHealthCoachEmpty")}</p>
      </div>
    );
  }

  return (
    <div className="profile-pref-card">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-surface-muted text-app-accent">
          <Activity className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="profile-pref-card-title">{t("profile.appleHealth")}</p>
          <p className="profile-pref-card-desc">
            {readOnly
              ? t("profile.appleHealthCoachDesc")
              : t("profile.appleHealthDesc")}
          </p>
        </div>
      </div>

      <div className="profile-pref-card-body space-y-3">
        {!readOnly && !canUseNative ? (
          <div className="rounded-xl border border-app-border bg-app-surface-muted px-3 py-3 text-sm text-app-muted">
            {t("profile.appleHealthIosOnly")}
          </div>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <span
            className={`inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-semibold ${
              isConnected
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-app-surface-muted text-app-muted"
            }`}
          >
            {isConnected
              ? t("profile.appleHealthStatusConnected")
              : t("profile.appleHealthStatusDisconnected")}
          </span>

          {preference.last_synced_at ? (
            <span className="text-xs text-app-subtle">
              {t("profile.appleHealthLastSync")}:{" "}
              {new Date(preference.last_synced_at).toLocaleString(
                locale === "en" ? "en-GB" : "nl-NL",
                { dateStyle: "short", timeStyle: "short" },
              )}
            </span>
          ) : null}
        </div>

        {today ? (
          <div className="rounded-xl border border-app-border bg-app-surface-muted px-4 py-3">
            <p className="text-xs font-medium uppercase tracking-wide text-app-subtle">
              {t("profile.appleHealthToday")}
            </p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-app-text">
              {formatSteps(today.steps)}{" "}
              <span className="text-sm font-medium text-app-muted">
                {t("profile.appleHealthStepsUnit")}
              </span>
            </p>
          </div>
        ) : null}

        {steps.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-app-border">
            <ul className="divide-y divide-app-border">
              {steps.map((row) => (
                <li
                  key={row.day}
                  className="flex min-h-[44px] items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="text-app-muted">
                    {formatDayLabel(row.day, locale)}
                  </span>
                  <span className="font-semibold tabular-nums text-app-text">
                    {formatSteps(row.steps)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : isConnected ? (
          <p className="text-sm text-app-muted">{t("profile.appleHealthNoData")}</p>
        ) : null}

        {!readOnly ? (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            {isConnected ? (
              <>
                <button
                  type="button"
                  disabled={busy || !canUseNative}
                  onClick={() => void handleSync()}
                  className="app-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-2 text-sm disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  {t("profile.appleHealthSync")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-app-border px-4 text-sm font-semibold text-app-muted transition hover:bg-app-surface-hover app-focus-ring disabled:opacity-50"
                >
                  {t("profile.appleHealthDisconnect")}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy || !canUseNative}
                onClick={() => void handleConnect()}
                className="app-btn-primary min-h-[44px] text-sm disabled:opacity-50"
              >
                {busy
                  ? t("profile.appleHealthConnecting")
                  : t("profile.appleHealthConnect")}
              </button>
            )}
          </div>
        ) : null}

        {message ? <p className="text-sm text-app-muted">{message}</p> : null}
      </div>
    </div>
  );
}
