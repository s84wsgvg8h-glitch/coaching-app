"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import CoachVerenigingTodosWidget from "@/components/dashboard/CoachVerenigingTodosWidget";
import EmptyState from "@/components/ui/EmptyState";
import { SkeletonList } from "@/components/ui/Skeleton";
import {
  PageContainer,
  PageHeader,
  Panel,
} from "@/components/ui/design-system";
import WedstrijdKalenderContent from "@/components/wedstrijd/WedstrijdKalenderContent";
import { isCoachLikeRole } from "@/lib/authRoles";
import { getAuthSessionToken } from "@/lib/coachApiAuth";
import { formatAthleteBirthDate } from "@/lib/coachOrganisationOverview";
import type { KnkfClubMember } from "@/lib/knkfClubMembers";

type ApiResponse = {
  configured?: boolean;
  clubName?: string | null;
  members?: KnkfClubMember[];
  fetchedAt?: string;
  error?: string;
};

type VerenigingTab = "wedstrijdkalender" | "clubleden";

const TAB_STORAGE_KEY = "limitless.vereniging.activeTab";

function dopingLabel(member: KnkfClubMember) {
  if (member.dopingIncomplete) return "Onvolledig";
  const parts: string[] = [];
  if (member.dopingDeelnemen) parts.push("Deelnemen");
  if (member.dopingCoachen) parts.push("Coachen");
  if (parts.length === 0) {
    if (
      member.dopingDeelnemen === null &&
      member.dopingCoachen === null
    ) {
      return "—";
    }
    return "Niet behaald";
  }
  return parts.join(" · ");
}

function dopingBadgeClass(member: KnkfClubMember) {
  if (member.dopingIncomplete) return "ui-badge-danger";
  if (member.dopingDeelnemen || member.dopingCoachen) return "ui-badge-success";
  return "ui-badge-muted";
}

function formatLidnummer(value: string | null | undefined) {
  return value?.trim() || "—";
}

function formatGeboortedatum(value: string | null | undefined) {
  if (!value?.trim()) return "—";
  return formatAthleteBirthDate(value) || value;
}

function readStoredTab(): VerenigingTab {
  if (typeof window === "undefined") return "clubleden";
  try {
    const stored = window.localStorage.getItem(TAB_STORAGE_KEY);
    if (stored === "wedstrijdkalender" || stored === "clubleden") return stored;
  } catch {
    // ignore
  }
  return "clubleden";
}

const AUTO_REFRESH_MS = 5 * 60 * 1000;

const TABS: Array<{ id: VerenigingTab; label: string }> = [
  { id: "wedstrijdkalender", label: "Wedstrijdkalender" },
  { id: "clubleden", label: "Clubleden" },
];

export default function VerenigingPage() {
  const { userId, role: authRole, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [members, setMembers] = useState<KnkfClubMember[]>([]);
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<VerenigingTab>("clubleden");

  const isCoach = isCoachLikeRole(authRole);

  useEffect(() => {
    setActiveTab(readStoredTab());
  }, []);

  function selectTab(tab: VerenigingTab) {
    setActiveTab(tab);
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // ignore
    }
  }

  const loadMembers = useCallback(async (options?: { soft?: boolean }) => {
    const soft = options?.soft === true;
    if (!soft) {
      setLoading(true);
      setError(null);
    }

    try {
      const token = await getAuthSessionToken();
      const response = await fetch("/api/knkf-club-members", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const json = (await response.json()) as ApiResponse;

      if (response.status === 503) {
        setConfigured(false);
        setMembers([]);
        setError(json.error || "Clubportaal niet geconfigureerd.");
        return;
      }

      if (!response.ok) {
        setConfigured(json.configured !== false);
        setError(json.error || "Clubleden ophalen mislukt.");
        if (!soft) setMembers([]);
        return;
      }

      setConfigured(true);
      setFetchedAt(json.fetchedAt || null);
      setMembers(json.members || []);
      setError(null);
    } catch {
      setError("Clubleden ophalen mislukt.");
      if (!soft) setMembers([]);
    } finally {
      if (!soft) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!isCoach) {
      setLoading(false);
      return;
    }
    void loadMembers();
  }, [authLoading, isCoach, loadMembers]);

  useEffect(() => {
    if (!isCoach || authLoading) return;

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void loadMembers({ soft: true });
      }
    };

    document.addEventListener("visibilitychange", onVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadMembers({ soft: true });
      }
    }, AUTO_REFRESH_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(intervalId);
    };
  }, [authLoading, isCoach, loadMembers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((member) => {
      const haystack = [
        member.name,
        member.lidnummer,
        member.geboortedatum,
        formatGeboortedatum(member.geboortedatum),
        member.membershipType,
        member.ageClass,
        member.studentStatus,
        dopingLabel(member),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [members, query]);

  const membersMeta = !error
    ? `${filtered.length} ${filtered.length === 1 ? "clublid" : "clubleden"}${
        fetchedAt
          ? ` · bijgewerkt ${new Date(fetchedAt).toLocaleString("nl-NL")}`
          : ""
      }`
    : null;

  return (
    <AppShell>
      <PageContainer size="full">
        <PageHeader title="Vereniging" />

        {authLoading || loading ? (
          <Panel className="mt-6">
            <SkeletonList rows={6} />
          </Panel>
        ) : !isCoach ? (
          <Panel className="mt-6">
            <EmptyState
              title="Alleen voor coaches"
              description="Deze pagina is alleen zichtbaar voor coaches."
            />
          </Panel>
        ) : (
          <>
            {userId ? (
              <CoachVerenigingTodosWidget
                coachId={userId}
                defaultExpanded
                className="mt-4"
              />
            ) : null}

            <div className="mt-6 min-w-0">
              <div
                role="tablist"
                aria-label="Vereniging secties"
                className="inline-flex w-full max-w-full flex-col gap-2 rounded-xl border border-app-border bg-app-surface-muted p-1 sm:w-auto sm:flex-row"
              >
                {TABS.map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      id={`vereniging-tab-${tab.id}`}
                      onClick={() => selectTab(tab.id)}
                      className={`min-h-11 flex-1 rounded-lg px-4 text-[13px] font-semibold transition app-focus-ring sm:flex-none sm:min-w-[10.5rem] ${
                        selected
                          ? "bg-app-surface text-app-text shadow-sm"
                          : "text-app-muted hover:text-app-text"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === "clubleden" ? (
                <div
                  role="tabpanel"
                  aria-labelledby="vereniging-tab-clubleden"
                  className="mt-4 min-w-0"
                >
                  {error && !configured ? (
                    <Panel>
                      <EmptyState
                        title="Clubportaal niet geconfigureerd"
                        description="Zet KNKF_CLUB_PORTAL_A en KNKF_CLUB_PORTAL_CODE (of KNKF_CLUB_PORTAL_URL) als server environment variables om clubleden te tonen."
                      />
                    </Panel>
                  ) : error ? (
                    <Panel>
                      <EmptyState
                        title="Kon clubleden niet laden"
                        description={error}
                      />
                    </Panel>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-[12px] text-app-muted">
                          {membersMeta}
                        </p>
                        <input
                          type="search"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Zoek op naam, lidnummer of klasse…"
                          className="ui-auth-input w-full min-h-[44px] px-3 py-2.5 sm:max-w-xs"
                          aria-label="Zoek clubleden"
                        />
                      </div>

                      <Panel className="mt-4 overflow-x-hidden p-0">
                        {filtered.length === 0 ? (
                          <div className="p-6">
                            <EmptyState
                              title="Geen resultaten"
                              description={
                                query
                                  ? "Geen clubleden matchen je zoekopdracht."
                                  : "Geen clubleden gevonden in het clubportaal."
                              }
                            />
                          </div>
                        ) : (
                          <>
                            <div className="table-compact-wrap hidden md:block">
                              <table className="w-full min-w-[720px] text-left text-[13px]">
                                <thead className="border-b border-app-border text-[11px] uppercase tracking-wide text-app-subtle">
                                  <tr>
                                    <th className="px-4 py-3 font-medium">
                                      Naam
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      Lidnummer
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      Geboortedatum
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      Lidmaatschap
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      Leeftijdsklasse
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      E-learning
                                    </th>
                                    <th className="px-4 py-3 font-medium">
                                      Student
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {filtered.map((member) => (
                                    <tr
                                      key={`${member.name}-${member.membershipType}`}
                                      className="border-b border-app-border/60 last:border-0"
                                    >
                                      <td className="px-4 py-3 font-medium text-app-text">
                                        {member.name}
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-app-muted">
                                        {formatLidnummer(member.lidnummer)}
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-3 text-app-muted">
                                        {formatGeboortedatum(
                                          member.geboortedatum,
                                        )}
                                      </td>
                                      <td className="px-4 py-3 text-app-muted">
                                        {member.membershipType || "—"}
                                      </td>
                                      <td className="px-4 py-3 text-app-muted">
                                        {member.ageClass || "—"}
                                      </td>
                                      <td className="px-4 py-3">
                                        <span
                                          className={`ui-badge ${dopingBadgeClass(member)}`}
                                        >
                                          {dopingLabel(member)}
                                        </span>
                                      </td>
                                      <td className="max-w-[220px] px-4 py-3 text-app-muted">
                                        <span className="line-clamp-2">
                                          {member.studentStatus || "—"}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            <ul className="divide-y divide-app-border/60 md:hidden">
                              {filtered.map((member) => (
                                <li
                                  key={`${member.name}-${member.membershipType}-m`}
                                  className="min-w-0 px-4 py-4"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="truncate text-[14px] font-semibold text-app-text">
                                        {member.name}
                                      </p>
                                      <p className="mt-1 text-[12px] text-app-muted">
                                        {[member.membershipType, member.ageClass]
                                          .filter(Boolean)
                                          .join(" · ") || "—"}
                                      </p>
                                      <p className="mt-1 text-[12px] text-app-subtle">
                                        Lidnr {formatLidnummer(member.lidnummer)}
                                        {" · "}
                                        {formatGeboortedatum(
                                          member.geboortedatum,
                                        )}
                                      </p>
                                    </div>
                                    <span
                                      className={`ui-badge shrink-0 ${dopingBadgeClass(member)}`}
                                    >
                                      {dopingLabel(member)}
                                    </span>
                                  </div>
                                  {member.studentStatus ? (
                                    <p className="mt-2 text-[11px] leading-relaxed text-app-subtle">
                                      Student: {member.studentStatus}
                                    </p>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </>
                        )}
                      </Panel>
                    </>
                  )}
                </div>
              ) : (
                <div
                  role="tabpanel"
                  aria-labelledby="vereniging-tab-wedstrijdkalender"
                  className="mt-4 min-w-0 overflow-x-hidden"
                >
                  <WedstrijdKalenderContent embedded />
                </div>
              )}
            </div>
          </>
        )}
      </PageContainer>
    </AppShell>
  );
}
