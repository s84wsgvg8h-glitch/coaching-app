"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ClipboardList, Trash2 } from "lucide-react";
import {
  createEmptyQuestion,
  loadCoachAthletesForForm,
  loadCoachFormResponses,
  loadCoachFormSummaries,
  publishCoachForm,
  retractAllPendingCoachFormRecipients,
  retractCoachFormRecipient,
  type CoachAthleteOption,
  type CoachFormQuestionDraft,
  type CoachFormResponseRow,
  type CoachFormSummary,
  coachFormDisplayTitle,
  isOptionListQuestionType,
} from "@/lib/coachForms";

type ChatCoachFormModalProps = {
  coachId: string;
  onClose: () => void;
  onPublished?: (sent: number) => void;
};

type TabKey = "create" | "responses";

export default function ChatCoachFormModal({
  coachId,
  onClose,
  onPublished,
}: ChatCoachFormModalProps) {
  const [tab, setTab] = useState<TabKey>("create");
  const [title, setTitle] = useState("");
  const [audience, setAudience] = useState<"all" | "selected">("all");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [questions, setQuestions] = useState<CoachFormQuestionDraft[]>([
    createEmptyQuestion("open_text"),
  ]);
  const [athletes, setAthletes] = useState<CoachAthleteOption[]>([]);
  const [selectedAthleteIds, setSelectedAthleteIds] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");

  const [summaries, setSummaries] = useState<CoachFormSummary[]>([]);
  const [selectedFormId, setSelectedFormId] = useState("");
  const [responses, setResponses] = useState<CoachFormResponseRow[]>([]);
  const [loadingResponses, setLoadingResponses] = useState(false);
  const [retractingAthleteId, setRetractingAthleteId] = useState<string | null>(
    null,
  );
  const [retractingAllPending, setRetractingAllPending] = useState(false);

  useEffect(() => {
    void loadCoachAthletesForForm(coachId).then(setAthletes);
    void loadCoachFormSummaries(coachId).then((rows) => {
      setSummaries(rows);
      if (rows[0]?.id) {
        setSelectedFormId(rows[0].id);
      }
    });
  }, [coachId]);

  useEffect(() => {
    if (tab !== "responses" || !selectedFormId) {
      return;
    }
    setLoadingResponses(true);
    void loadCoachFormResponses(selectedFormId).then((rows) => {
      setResponses(rows);
      setLoadingResponses(false);
    });
  }, [tab, selectedFormId]);

  const selectedAthleteCount = useMemo(() => {
    if (audience === "all") {
      return athletes.length;
    }
    return selectedAthleteIds.length;
  }, [audience, athletes.length, selectedAthleteIds.length]);

  const pendingRecipientCount = useMemo(
    () => responses.filter((row) => row.status === "pending").length,
    [responses],
  );

  const selectedFormSummary = useMemo(
    () => summaries.find((row) => row.id === selectedFormId) ?? null,
    [summaries, selectedFormId],
  );

  async function refreshResponsesAndSummaries() {
    if (!selectedFormId) {
      return;
    }
    const [rows, refreshedSummaries] = await Promise.all([
      loadCoachFormResponses(selectedFormId),
      loadCoachFormSummaries(coachId),
    ]);
    setResponses(rows);
    setSummaries(refreshedSummaries);
  }

  async function handleRetractRecipient(athleteId: string) {
    if (!selectedFormId) {
      return;
    }
    setRetractingAthleteId(athleteId);
    setError("");
    const result = await retractCoachFormRecipient({
      formId: selectedFormId,
      athleteId,
    });
    setRetractingAthleteId(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    await refreshResponsesAndSummaries();
  }

  async function handleRetractAllPending() {
    if (!selectedFormId || pendingRecipientCount === 0) {
      return;
    }
    const confirmed = window.confirm(
      `Formulier intrekken bij ${pendingRecipientCount} atleet${pendingRecipientCount === 1 ? "" : "en"} die het nog niet hebben geopend?`,
    );
    if (!confirmed) {
      return;
    }
    setRetractingAllPending(true);
    setError("");
    const result = await retractAllPendingCoachFormRecipients(selectedFormId);
    setRetractingAllPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    await refreshResponsesAndSummaries();
  }

  function toggleAthlete(id: string) {
    setSelectedAthleteIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }

  function updateQuestion(
    localId: string,
    patch: Partial<CoachFormQuestionDraft>,
  ) {
    setQuestions((current) =>
      current.map((question) =>
        question.localId === localId ? { ...question, ...patch } : question,
      ),
    );
  }

  function removeQuestion(localId: string) {
    setQuestions((current) =>
      current.length <= 1
        ? current
        : current.filter((question) => question.localId !== localId),
    );
  }

  async function handlePublish() {
    setPublishing(true);
    setError("");
    const result = await publishCoachForm({
      coachId,
      title,
      audience,
      isAnonymous,
      athleteIds: audience === "selected" ? selectedAthleteIds : undefined,
      questions,
    });
    setPublishing(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    onPublished?.(result.sent);
    const refreshed = await loadCoachFormSummaries(coachId);
    setSummaries(refreshed);
    if (result.formId) {
      setSelectedFormId(result.formId);
    }
    setTab("responses");
    setTitle("");
    setQuestions([createEmptyQuestion("open_text")]);
    setSelectedAthleteIds([]);
    setAudience("all");
    setIsAnonymous(false);
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--app-overlay)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-center">
      <div className="ui-panel flex max-h-[90dvh] w-full min-w-0 max-w-2xl flex-col overflow-hidden">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-app-border pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 shrink-0 text-app-accent" />
              <h2 className="text-[17px] font-semibold tracking-tight text-app-text">
                Formulier
              </h2>
            </div>
            <p className="mt-1 text-sm text-app-muted">
              Stuur een vragenlijst naar je atleten. Ze zien het bij openen van de app.
            </p>
          </div>
          <button type="button" onClick={onClose} className="app-btn-secondary shrink-0">
            Sluiten
          </button>
        </div>

        <div className="mt-4 flex shrink-0 gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setTab("create")}
            className={`app-focus-ring min-h-[44px] shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              tab === "create"
                ? "bg-app-accent text-white"
                : "border border-app-border bg-app-surface text-app-muted hover:bg-app-surface-hover"
            }`}
          >
            Nieuw formulier
          </button>
          <button
            type="button"
            onClick={() => setTab("responses")}
            className={`app-focus-ring min-h-[44px] shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              tab === "responses"
                ? "bg-app-accent text-white"
                : "border border-app-border bg-app-surface text-app-muted hover:bg-app-surface-hover"
            }`}
          >
            Inzendingen
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {tab === "create" ? (
            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-app-text">
                  Titel <span className="font-normal text-app-muted">(optioneel)</span>
                </span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Bijv. Weekcheck-in (laat leeg voor alleen vragen)"
                  className="w-full rounded-xl border border-app-border bg-app-surface px-4 py-3 text-base text-app-text app-focus-ring md:text-sm"
                />
              </label>

              <div className="rounded-xl border border-app-border bg-app-surface p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-app-text">Anoniem</p>
                    <p className="mt-1 text-sm text-app-muted">
                      Atleten zien hun antwoorden als anoniem. Jij ziet geen namen bij
                      ingevulde inzendingen.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isAnonymous}
                    onClick={() => setIsAnonymous((current) => !current)}
                    className={`app-focus-ring min-h-[44px] shrink-0 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                      isAnonymous
                        ? "bg-app-accent text-white"
                        : "border border-app-border text-app-muted"
                    }`}
                  >
                    {isAnonymous ? "Aan" : "Uit"}
                  </button>
                </div>
              </div>

              <FormSection title="Vragen">
                <div className="space-y-4">
                  {questions.map((question, index) => (
                    <QuestionCard key={question.localId}>
                      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm font-semibold text-app-text">Vraag {index + 1}</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(question.localId, {
                                questionType: "multiple_choice",
                                options:
                                  question.options.length >= 2
                                    ? question.options
                                    : ["", ""],
                              })
                            }
                            className={`app-focus-ring min-h-[44px] rounded-lg px-3 text-xs font-semibold ${
                              question.questionType === "multiple_choice"
                                ? "bg-app-accent text-white"
                                : "border border-app-border text-app-muted"
                            }`}
                          >
                            Meerkeuze
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(question.localId, {
                                questionType: "open_text",
                                options: [],
                              })
                            }
                            className={`app-focus-ring min-h-[44px] rounded-lg px-3 text-xs font-semibold ${
                              question.questionType === "open_text"
                                ? "bg-app-accent text-white"
                                : "border border-app-border text-app-muted"
                            }`}
                          >
                            Open vraag
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(question.localId, {
                                questionType: "slider",
                                options:
                                  question.options.length >= 2
                                    ? question.options
                                    : ["", ""],
                              })
                            }
                            className={`app-focus-ring min-h-[44px] rounded-lg px-3 text-xs font-semibold ${
                              question.questionType === "slider"
                                ? "bg-app-accent text-white"
                                : "border border-app-border text-app-muted"
                            }`}
                          >
                            Slider
                          </button>
                          {questions.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => removeQuestion(question.localId)}
                              className="app-focus-ring inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-app-border text-app-muted"
                              aria-label="Vraag verwijderen"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <input
                        value={question.prompt}
                        onChange={(event) =>
                          updateQuestion(question.localId, { prompt: event.target.value })
                        }
                        placeholder="Stel je vraag"
                        className="w-full rounded-xl border border-app-border bg-app-surface px-4 py-3 text-base text-app-text app-focus-ring md:text-sm"
                      />

                      {isOptionListQuestionType(question.questionType) ? (
                        <div className="mt-3 space-y-2">
                          {question.questionType === "slider" ? (
                            <p className="text-xs text-app-muted">
                              Opties vormen de stappen op de slider (van links naar rechts).
                            </p>
                          ) : null}
                          {question.options.map((option, optionIndex) => (
                            <div key={`${question.localId}-opt-${optionIndex}`} className="flex gap-2">
                              <input
                                value={option}
                                onChange={(event) => {
                                  const next = [...question.options];
                                  next[optionIndex] = event.target.value;
                                  updateQuestion(question.localId, { options: next });
                                }}
                                placeholder={`Optie ${optionIndex + 1}`}
                                className="min-w-0 flex-1 rounded-xl border border-app-border bg-app-surface px-4 py-3 text-base text-app-text app-focus-ring md:text-sm"
                              />
                              {question.options.length > 2 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateQuestion(question.localId, {
                                      options: question.options.filter(
                                        (_, idx) => idx !== optionIndex,
                                      ),
                                    });
                                  }}
                                  className="app-focus-ring min-h-[44px] min-w-[44px] rounded-xl border border-app-border text-sm font-semibold"
                                >
                                  ×
                                </button>
                              ) : null}
                            </div>
                          ))}
                          {question.options.length < 8 ? (
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(question.localId, {
                                  options: [...question.options, ""],
                                })
                              }
                              className="text-sm font-semibold text-app-accent"
                            >
                              Optie toevoegen
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </QuestionCard>
                  ))}
                </div>
              </FormSection>

              <FormSection title="Doelgroep">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setAudience("all")}
                    className={`app-focus-ring min-h-[44px] flex-1 rounded-xl px-4 py-2 text-sm font-semibold ${
                      audience === "all"
                        ? "bg-app-accent text-white"
                        : "border border-app-border text-app-muted"
                    }`}
                  >
                    Alle atleten
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudience("selected")}
                    className={`app-focus-ring min-h-[44px] flex-1 rounded-xl px-4 py-2 text-sm font-semibold ${
                      audience === "selected"
                        ? "bg-app-accent text-white"
                        : "border border-app-border text-app-muted"
                    }`}
                  >
                    Selecteer atleten
                  </button>
                </div>

                {audience === "selected" ? (
                  <div className="mt-3 max-h-52 space-y-1 overflow-y-auto rounded-xl border border-app-border p-2">
                    {athletes.length === 0 ? (
                      <p className="px-2 py-3 text-sm text-app-muted">Geen atleten gevonden.</p>
                    ) : (
                      athletes.map((athlete) => {
                        const checked = selectedAthleteIds.includes(athlete.id);
                        return (
                          <label
                            key={athlete.id}
                            className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-app-surface-hover"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAthlete(athlete.id)}
                              className="h-4 w-4 accent-[var(--app-accent)]"
                            />
                            <span className="min-w-0 truncate text-sm text-app-text">
                              {athlete.full_name || "Atleet"}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-app-muted">
                    Wordt verstuurd naar {athletes.length} gekoppelde atleten.
                  </p>
                )}
              </FormSection>

              {error ? <p className="text-sm text-app-destructive">{error}</p> : null}

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={onClose} className="app-btn-secondary min-h-[44px]">
                  Annuleren
                </button>
                <button
                  type="button"
                  disabled={publishing || selectedAthleteCount === 0}
                  onClick={() => void handlePublish()}
                  className="app-btn-primary min-h-[44px] disabled:opacity-60"
                >
                  {publishing ? "Versturen..." : `Versturen (${selectedAthleteCount})`}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {summaries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-app-border px-4 py-8 text-center text-sm text-app-muted">
                  Nog geen formulieren verstuurd.
                </p>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-app-text">
                      Formulier kiezen
                    </span>
                    <select
                      value={selectedFormId}
                      onChange={(event) => setSelectedFormId(event.target.value)}
                      className="w-full rounded-xl border border-app-border bg-app-surface px-4 py-3 text-base text-app-text app-focus-ring md:text-sm"
                    >
                      {summaries.map((row) => (
                        <option key={row.id} value={row.id}>
                          {coachFormDisplayTitle(row.title)}
                          {row.is_anonymous ? " · Anoniem" : ""} · {row.completed_count}/
                          {row.recipient_count} ingevuld
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedFormSummary?.is_anonymous ? (
                    <p className="rounded-xl border border-app-border bg-app-surface px-4 py-3 text-sm text-app-muted">
                      Dit formulier is anoniem. Ingevulde antwoorden worden zonder naam
                      getoond; openstaande ontvangers blijven zichtbaar voor intrekken.
                    </p>
                  ) : null}

                  {pendingRecipientCount > 0 ? (
                    <button
                      type="button"
                      disabled={retractingAllPending || Boolean(retractingAthleteId)}
                      onClick={() => void handleRetractAllPending()}
                      className="app-focus-ring min-h-[44px] w-full rounded-xl border border-app-border bg-app-surface px-4 py-2 text-sm font-semibold text-app-text transition-colors hover:bg-app-surface-hover disabled:opacity-60 sm:w-auto"
                    >
                      {retractingAllPending
                        ? "Bezig met intrekken…"
                        : `Intrekken voor wie nog niet geopend heeft (${pendingRecipientCount})`}
                    </button>
                  ) : null}

                  {error && tab === "responses" ? (
                    <p className="text-sm text-app-destructive">{error}</p>
                  ) : null}

                  {loadingResponses ? (
                    <p className="text-sm text-app-muted">Inzendingen laden…</p>
                  ) : responses.length === 0 ? (
                    <p className="text-sm text-app-muted">Nog geen inzendingen.</p>
                  ) : (
                    <div className="space-y-3">
                      {responses.map((row) => (
                        <div
                          key={row.rowKey}
                          className="rounded-xl border border-app-border bg-app-surface p-4"
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <p className="font-semibold text-app-text">{row.athleteName}</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold uppercase tracking-wide text-app-muted">
                                {row.status === "completed"
                                  ? "Ingevuld"
                                  : row.status === "dismissed"
                                    ? "Overgeslagen"
                                    : "Open"}
                              </span>
                              {row.status === "pending" && row.athleteId ? (
                                <button
                                  type="button"
                                  disabled={
                                    retractingAthleteId === row.athleteId ||
                                    retractingAllPending
                                  }
                                  onClick={() => void handleRetractRecipient(row.athleteId!)}
                                  className="app-focus-ring min-h-[44px] rounded-lg border border-app-border px-3 py-2 text-xs font-semibold text-app-text transition-colors hover:bg-app-surface-hover disabled:opacity-60"
                                >
                                  {retractingAthleteId === row.athleteId
                                    ? "Intrekken…"
                                    : "Intrekken"}
                                </button>
                              ) : null}
                            </div>
                          </div>
                          {row.answers.length > 0 ? (
                            <div className="mt-3 space-y-2">
                              {row.answers.map((answer) => (
                                <div key={answer.questionId} className="text-sm">
                                  <p className="text-app-muted">{answer.prompt}</p>
                                  <p className="font-medium text-app-text">
                                    {answer.questionType === "open_text"
                                      ? answer.answerText || "—"
                                      : answer.optionLabel || "—"}
                                  </p>
                                </div>
                              ))}
                            </div>
                          ) : row.status === "pending" ? (
                            <p className="mt-3 text-sm text-app-muted">Nog niet ingevuld.</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FormSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-app-text">{title}</h3>
      {children}
    </section>
  );
}

function QuestionCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-app-border bg-app-surface p-4">{children}</div>
  );
}