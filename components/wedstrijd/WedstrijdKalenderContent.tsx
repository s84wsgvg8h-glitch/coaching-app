"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/components/AuthProvider";
import EmptyState from "@/components/ui/EmptyState";
import { SkeletonList } from "@/components/ui/Skeleton";
import { PageHeader, Panel, SectionHeader } from "@/components/ui/design-system";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  formatCompetitionDateRange,
  getTodayDateString,
  isUpcomingCompetition,
  type Competition,
} from "@/lib/competitions";
import SeasonPlannerView from "@/components/wedstrijd/SeasonPlannerView";

type EditForm = {
  naam: string;
  startDate: string;
  endDate: string;
};

function emptyEditForm(): EditForm {
  return { naam: "", startDate: "", endDate: "" };
}

export type WedstrijdKalenderContentProps = {
  /** When true, skip page chrome / athlete redirect (used inside /vereniging). */
  embedded?: boolean;
  className?: string;
};

export default function WedstrijdKalenderContent({
  embedded = false,
  className,
}: WedstrijdKalenderContentProps) {
  const { userId: authUserId, role: authRole, loading: authLoading } = useAuth();
  const [wedstrijden, setWedstrijden] = useState<Competition[]>([]);
  const [naam, setNaam] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [toevoegenLoading, setToevoegenLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm>(emptyEditForm());
  const [opslaanLoading, setOpslaanLoading] = useState(false);
  const [isCoach, setIsCoach] = useState(false);
  const [upcomingExpanded, setUpcomingExpanded] = useState(false);
  const [addCompetitionExpanded, setAddCompetitionExpanded] = useState(false);
  const [seasonAssignments, setSeasonAssignments] = useState<
    Array<{ athleteId: string; athleteName: string; competitionId: string }>
  >([]);

  async function initPage() {
    if (!authUserId) {
      await haalWedstrijdenOp();
      return;
    }

    const coachViewer = isCoachLikeRole(authRole);
    setIsCoach(coachViewer);

    if (coachViewer) {
      await loadSeasonAssignments();
    }

    await haalWedstrijdenOp();
  }

  useEffect(() => {
    if (authLoading) return;
    if (!embedded && authUserId && authRole === "atleet") {
      window.location.href = "/meet-week";
      return;
    }
    void initPage();
    // initPage closes over latest auth + embedded flags
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, authRole, authUserId, embedded]);

  async function loadSeasonAssignments() {
    const { data: rows } = await supabase
      .from("athlete_competitions")
      .select("athlete_id, competition_id");

    if (!rows?.length) {
      setSeasonAssignments([]);
      return;
    }

    const athleteIds = [...new Set(rows.map((row) => row.athlete_id as string))];
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", athleteIds);

    const nameById = new Map(
      (profiles || []).map((profile) => [
        profile.id as string,
        profile.full_name as string | null,
      ]),
    );

    setSeasonAssignments(
      rows.map((row) => ({
        athleteId: row.athlete_id as string,
        athleteName: nameById.get(row.athlete_id as string) || "Atleet",
        competitionId: row.competition_id as string,
      })),
    );
  }

  async function haalWedstrijdenOp() {
    setLoading(true);

    const { data, error } = await supabase
      .from("wedstrijden")
      .select("id, naam, start_date, end_date, created_at")
      .order("start_date", { ascending: true });

    if (error) {
      alert(error.message);
      console.error(error);
      setLoading(false);
      return;
    }

    setWedstrijden((data || []) as Competition[]);
    setLoading(false);
  }

  async function voegWedstrijdToe() {
    if (!naam.trim() || !startDate) {
      alert("Vul een wedstrijdnaam en startdatum in.");
      return;
    }

    const resolvedEndDate = endDate || startDate;

    if (resolvedEndDate < startDate) {
      alert("De einddatum mag niet voor de startdatum liggen.");
      return;
    }

    setToevoegenLoading(true);

    const { error } = await supabase.from("wedstrijden").insert([
      {
        naam: naam.trim(),
        datum: startDate,
        start_date: startDate,
        end_date: resolvedEndDate,
      },
    ]);

    if (error) {
      alert(error.message);
      console.error(error);
      setToevoegenLoading(false);
      return;
    }

    setNaam("");
    setStartDate("");
    setEndDate("");
    setToevoegenLoading(false);
    setAddCompetitionExpanded(false);

    await haalWedstrijdenOp();
  }

  function startBewerken(wedstrijd: Competition) {
    setEditingId(wedstrijd.id);
    setEditForm({
      naam: wedstrijd.naam,
      startDate: wedstrijd.start_date,
      endDate: wedstrijd.end_date,
    });
  }

  function annuleerBewerken() {
    setEditingId(null);
    setEditForm(emptyEditForm());
  }

  async function slaWedstrijdOp(id: string) {
    if (!editForm.naam.trim() || !editForm.startDate) {
      alert("Vul een wedstrijdnaam en startdatum in.");
      return;
    }

    const resolvedEndDate = editForm.endDate || editForm.startDate;

    if (resolvedEndDate < editForm.startDate) {
      alert("De einddatum mag niet voor de startdatum liggen.");
      return;
    }

    setOpslaanLoading(true);

    const { error } = await supabase
      .from("wedstrijden")
      .update({
        naam: editForm.naam.trim(),
        datum: editForm.startDate,
        start_date: editForm.startDate,
        end_date: resolvedEndDate,
      })
      .eq("id", id);

    setOpslaanLoading(false);

    if (error) {
      alert(error.message);
      console.error(error);
      return;
    }

    annuleerBewerken();
    await haalWedstrijdenOp();
  }

  async function verwijderWedstrijd(id: string) {
    const zeker = confirm(
      "Weet je zeker dat je deze wedstrijd wilt verwijderen?"
    );

    if (!zeker) return;

    const { error } = await supabase
      .from("wedstrijden")
      .delete()
      .eq("id", id);

    if (error) {
      alert(error.message);
      console.error(error);
      return;
    }

    if (editingId === id) {
      annuleerBewerken();
    }

    setWedstrijden(wedstrijden.filter((wedstrijd) => wedstrijd.id !== id));
  }

  function renderWedstrijdRow(wedstrijd: Competition, muted = false) {
    const isEditing = editingId === wedstrijd.id;

    if (isEditing) {
      return (
        <div
          key={wedstrijd.id}
          className="rounded-xl border border-app-border bg-app-surface-muted p-4"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <input
              type="text"
              value={editForm.naam}
              onChange={(event) =>
                setEditForm((current) => ({
                  ...current,
                  naam: event.target.value,
                }))
              }
              placeholder="Naam van wedstrijd"
              className="ui-auth-input px-3 py-2.5 md:col-span-2"
            />

            <input
              type="date"
              value={editForm.startDate}
              onChange={(event) =>
                setEditForm((current) => ({
                  ...current,
                  startDate: event.target.value,
                }))
              }
              aria-label="Startdatum"
              className="ui-auth-input px-3 py-2.5"
            />

            <input
              type="date"
              value={editForm.endDate}
              onChange={(event) =>
                setEditForm((current) => ({
                  ...current,
                  endDate: event.target.value,
                }))
              }
              aria-label="Einddatum"
              className="ui-auth-input px-3 py-2.5"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void slaWedstrijdOp(wedstrijd.id)}
              disabled={opslaanLoading}
              className="app-btn-primary disabled:opacity-50"
            >
              {opslaanLoading ? "Opslaan..." : "Opslaan"}
            </button>

            <button
              type="button"
              onClick={annuleerBewerken}
              disabled={opslaanLoading}
              className="app-btn-secondary disabled:opacity-50"
            >
              Annuleren
            </button>
          </div>
        </div>
      );
    }

    const linkedCount = seasonAssignments.filter(
      (row) => row.competitionId === wedstrijd.id,
    ).length;

    return (
      <div
        key={wedstrijd.id}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition hover:border-app-border-strong ${
          muted
            ? "border-app-border bg-app-surface-muted/50 opacity-80"
            : "border-app-border bg-app-surface-muted"
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold text-app-text">
              {wedstrijd.naam}
            </h3>
            <span
              className={`ui-badge ${
                linkedCount > 0 ? "ui-badge-success" : "ui-badge-muted"
              }`}
            >
              {linkedCount > 0
                ? `${linkedCount} atleet${linkedCount > 1 ? "en" : ""}`
                : "Gepland"}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-app-muted">
            {formatCompetitionDateRange(
              wedstrijd.start_date,
              wedstrijd.end_date,
            )}
          </p>
        </div>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => startBewerken(wedstrijd)}
            className="app-btn-secondary app-focus-ring min-h-[44px] !px-3 !py-1.5 text-[12px] md:min-h-0"
          >
            Aanpassen
          </button>

          <button
            type="button"
            onClick={() => void verwijderWedstrijd(wedstrijd.id)}
            className="app-btn-secondary app-focus-ring min-h-[44px] !px-3 !py-1.5 text-[12px] !text-app-destructive md:min-h-0"
          >
            Verwijderen
          </button>
        </div>
      </div>
    );
  }

  const today = getTodayDateString();
  const upcomingWedstrijden = wedstrijden.filter((wedstrijd) =>
    isUpcomingCompetition(wedstrijd, today),
  );
  const pastWedstrijden = wedstrijden.filter(
    (wedstrijd) => !isUpcomingCompetition(wedstrijd, today),
  );

  const rootClassName = [
    embedded ? "min-w-0 space-y-6" : "min-w-0",
    className || "",
  ]
    .join(" ")
    .trim();

  return (
    <div className={rootClassName}>
      {!embedded ? <PageHeader title="Wedstrijdkalender" /> : null}

        {isCoach ? (
          <Panel className={embedded ? "" : "mt-6"}>
            <SectionHeader
              title="Seizoensplanner"
              description="Overzicht per maand: welke atleten aan welke wedstrijd zijn gekoppeld."
            />
            <SeasonPlannerView
              competitions={upcomingWedstrijden}
              assignments={seasonAssignments}
            />
          </Panel>
        ) : null}

        <Panel
          className={`${embedded || isCoach ? "" : "mt-6 "}overflow-hidden !p-0`}
        >
          <button
            type="button"
            onClick={() => setAddCompetitionExpanded((open) => !open)}
            aria-expanded={addCompetitionExpanded}
            aria-controls="wedstrijd-toevoegen-form"
            className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left app-focus-ring"
          >
            <h2 className="text-[15px] font-semibold text-app-text">
              Wedstrijd toevoegen
            </h2>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-app-muted transition ${
                addCompetitionExpanded ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
            <span className="sr-only">
              {addCompetitionExpanded ? "Formulier inklappen" : "Formulier uitklappen"}
            </span>
          </button>

          {addCompetitionExpanded ? (
            <div
              id="wedstrijd-toevoegen-form"
              className="border-t border-app-border px-4 pb-4 pt-3"
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <input
                  type="text"
                  value={naam}
                  onChange={(e) => setNaam(e.target.value)}
                  placeholder="Naam van wedstrijd"
                  className="ui-auth-input min-h-[44px] px-3 py-2.5 md:col-span-2"
                />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  aria-label="Startdatum"
                  className="ui-auth-input min-h-[44px] px-3 py-2.5"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  aria-label="Einddatum"
                  className="ui-auth-input min-h-[44px] px-3 py-2.5"
                />
                <button
                  type="button"
                  onClick={() => void voegWedstrijdToe()}
                  disabled={toevoegenLoading}
                  className="app-btn-primary min-h-[44px] disabled:opacity-50 md:col-span-4"
                >
                  {toevoegenLoading ? "Toevoegen..." : "Wedstrijd toevoegen"}
                </button>
              </div>
            </div>
          ) : null}
        </Panel>

        <Panel className={`${embedded ? "" : "mt-6 "}overflow-hidden !p-0`}>
          <button
            type="button"
            onClick={() => setUpcomingExpanded((open) => !open)}
            className="flex w-full items-center justify-between gap-3 border-b border-app-border px-4 py-3 text-left app-focus-ring"
          >
            <h2 className="text-[15px] font-semibold text-app-text">Alle wedstrijden</h2>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-app-muted transition ${
                upcomingExpanded ? "rotate-180" : ""
              }`}
            />
          </button>

          {upcomingExpanded ? (
            <div className="space-y-6 p-4">
              <section>
                <h3 className="mb-3 text-[13px] font-semibold text-app-text">
                  Aankomend
                </h3>
                {loading ? (
                  <SkeletonList rows={3} />
                ) : upcomingWedstrijden.length === 0 ? (
                  <EmptyState
                    title="Geen aankomende wedstrijden"
                    description="Voeg hierboven je eerste wedstrijd toe."
                    compact
                  />
                ) : (
                  <div className="space-y-2">
                    {upcomingWedstrijden.map((wedstrijd) =>
                      renderWedstrijdRow(wedstrijd),
                    )}
                  </div>
                )}
              </section>

              {!loading && pastWedstrijden.length > 0 ? (
                <section className="border-t border-app-border pt-5">
                  <h3 className="mb-3 text-[13px] font-semibold text-app-muted">
                    Afgelopen
                  </h3>
                  <div className="space-y-2">
                    {pastWedstrijden.map((wedstrijd) =>
                      renderWedstrijdRow(wedstrijd, true),
                    )}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </Panel>
    </div>
  );
}
