"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { SkeletonCard } from "@/components/ui/Skeleton";
import { useVerenigingTodos } from "@/hooks/useVerenigingTodos";
import { useKnkfCoachRegistrationNeeds } from "@/hooks/useKnkfCoachRegistrationNeeds";
import type { VerenigingTodoItem } from "@/lib/verenigingTodos";
import {
  acceptVerenigingNameLink,
  dismissVerenigingNameLink,
} from "@/lib/verenigingNameLinks";
import {
  addCustomVerenigingTodo,
  CUSTOM_VERENIGING_TODO_AREAS,
  CUSTOM_VERENIGING_TODO_AREA_LABELS,
  removeCustomVerenigingTodo,
  type CustomVerenigingTodoArea,
} from "@/lib/verenigingCustomTodos";
import { dismissVerenigingTodo } from "@/lib/verenigingTodoDismissals";
import {
  completeKnkfCoachRegistrationNeed,
  type KnkfCoachRegistrationNeed,
} from "@/lib/knkfCoachRegistrationAlerts";
import { COACH_TODOS_CHANGED_EVENT } from "@/lib/coachTodos";
import { queryKeys } from "@/lib/queryKeys";

type CoachVerenigingTodosWidgetProps = {
  coachId: string;
  /** Default expanded on /vereniging; collapsed on dashboard. */
  defaultExpanded?: boolean;
  className?: string;
};

const registrationTextClass =
  "m-0 min-h-11 min-w-0 flex-1 break-words py-2 text-[12px] font-medium leading-snug text-app-text sm:min-h-0 sm:py-0";

function todoHref(item: VerenigingTodoItem) {
  if (item.kind === "custom") return "/vereniging";
  if (item.kind === "missing_fields" && item.athleteId) {
    return `/profile/${item.athleteId}?focus=geboortedatum`;
  }
  if (item.athleteId) return `/athletes/${item.athleteId}`;
  return "/vereniging";
}

function customSuffix(item: VerenigingTodoItem): string | null {
  if (item.kind !== "custom") return null;
  if (item.area) return CUSTOM_VERENIGING_TODO_AREA_LABELS[item.area];
  const legacyName = item.athleteName.trim();
  return legacyName || null;
}

function CustomTodoLabel({ item }: { item: VerenigingTodoItem }) {
  const suffix = customSuffix(item);
  return (
    <>
      {item.detail}
      {suffix ? (
        <span className="ml-1 font-normal text-app-muted">· {suffix}</span>
      ) : null}
    </>
  );
}

function dismissLabel(item: VerenigingTodoItem) {
  if (item.kind === "custom") {
    const suffix = customSuffix(item);
    return suffix
      ? `Negeren: ${item.detail} · ${suffix}`
      : `Negeren: ${item.detail}`;
  }
  return `Negeren: ${item.athleteName} · ${item.detail}`;
}

function dueToneClass(tone: KnkfCoachRegistrationNeed["dueTone"]) {
  if (tone === "overdue") return "font-semibold text-red-400";
  if (tone === "today") return "text-app-text";
  return "text-app-muted";
}

function registrationHref(athleteId: string) {
  const id = athleteId.trim();
  return id ? `/athletes/${id}` : null;
}

export default function CoachVerenigingTodosWidget({
  coachId,
  defaultExpanded = false,
  className,
}: CoachVerenigingTodosWidgetProps) {
  const queryClient = useQueryClient();
  const { data, isPending } = useVerenigingTodos(coachId);
  const {
    data: registrationNeeds = [],
    isPending: registrationsPending,
  } = useKnkfCoachRegistrationNeeds(coachId);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftArea, setDraftArea] =
    useState<CustomVerenigingTodoArea>("algemeen");
  const [savingCustom, setSavingCustom] = useState(false);
  const clubReady = Boolean(data?.configured);
  const items = clubReady ? (data?.items ?? []) : [];
  const count = items.length + registrationNeeds.length;

  async function refreshTodos() {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.verenigingTodos(coachId),
    });
  }

  async function refreshRegistrationNeeds() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.knkfCoachRegistrationNeeds(coachId),
      }),
      queryClient.invalidateQueries({
        queryKey: ["coach-todos", coachId],
      }),
    ]);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(COACH_TODOS_CHANGED_EVENT));
    }
  }

  function resetComposer() {
    setDraftText("");
    setDraftArea("algemeen");
  }

  async function onAccept(item: VerenigingTodoItem) {
    if (!item.athleteId || !item.suggestedClubName || busyId) return;
    setBusyId(item.id);
    try {
      const { error } = await acceptVerenigingNameLink(
        item.athleteId,
        item.suggestedClubName,
      );
      if (error) {
        console.error("Naamkoppeling accepteren mislukt", error.message);
        return;
      }
      await refreshTodos();
    } finally {
      setBusyId(null);
    }
  }

  async function onDismiss(item: VerenigingTodoItem) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      if (item.kind === "custom" && item.customId) {
        const { error } = await removeCustomVerenigingTodo(
          coachId,
          item.customId,
        );
        if (error) {
          console.error("Custom to-do verwijderen mislukt", error.message);
          return;
        }
        await refreshTodos();
        return;
      }

      if (item.kind === "name_link_suggestion" && item.suggestedClubName) {
        if (item.athleteId) {
          const { error } = await dismissVerenigingNameLink(
            coachId,
            item.athleteId,
            item.suggestedClubName,
          );
          if (error) {
            console.error("Naamkoppeling afwijzen mislukt", error.message);
            return;
          }
        }
      }

      const { error } = await dismissVerenigingTodo(coachId, item.kind, {
        athleteId: item.athleteId,
        athleteName: item.athleteName,
        customId: item.customId,
      });
      if (error) {
        console.error("Vereniging to-do negeren mislukt", error.message);
        return;
      }
      await refreshTodos();
    } finally {
      setBusyId(null);
    }
  }

  async function onDismissRegistration(todoId: string) {
    if (busyId) return;
    const busyKey = `coach-reg:${todoId}`;
    setBusyId(busyKey);
    try {
      const { error, updated } = await completeKnkfCoachRegistrationNeed(
        coachId,
        todoId,
      );
      if (error) {
        console.error("Coach-inschrijving afronden mislukt", error.message);
        return;
      }
      if (!updated) {
        console.error(
          "Coach-inschrijving afronden mislukt",
          "To-do niet gevonden.",
        );
      }
      await refreshRegistrationNeeds();
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateCustom(event: FormEvent) {
    event.preventDefault();
    if (savingCustom || !draftText.trim()) return;
    setSavingCustom(true);
    try {
      const { error } = await addCustomVerenigingTodo(coachId, {
        text: draftText,
        area: draftArea,
      });
      if (error) {
        console.error("Custom to-do opslaan mislukt", error.message);
        return;
      }
      resetComposer();
      setComposerOpen(false);
      setExpanded(true);
      await refreshTodos();
    } finally {
      setSavingCustom(false);
    }
  }

  if (isPending || registrationsPending) {
    return (
      <div className={`dashboard-vereniging-todos-widget ${className || ""}`}>
        <SkeletonCard />
      </div>
    );
  }

  if (!clubReady && registrationNeeds.length === 0) {
    return null;
  }

  const title =
    count === 1 ? "Vereniging to-do" : "Vereniging to-do's";

  return (
    <div className={`min-w-0 overflow-x-hidden ${className || ""}`}>
      <div className="dashboard-vereniging-todos-widget ui-panel-compact">
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          aria-controls="dashboard-vereniging-todos-list"
          className="flex min-h-11 w-full items-center gap-3 text-left app-focus-ring rounded-lg -mx-1 px-1"
        >
          <div
            className="dashboard-vereniging-todos-icon"
            aria-hidden="true"
          >
            <span className="tabular-nums">{count}</span>
          </div>
          <p className="min-w-0 flex-1 leading-none text-[15px] font-semibold text-app-text">
            {title}
          </p>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-app-subtle transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
          <span className="sr-only">
            {expanded ? "Lijst inklappen" : "Lijst uitklappen"}
          </span>
        </button>
        {expanded ? (
          count === 0 ? (
            <p className="mt-2.5 text-[12px] text-app-muted">
              Geen openstaande vereniging to-do&apos;s.
            </p>
          ) : (
            <ul
              id="dashboard-vereniging-todos-list"
              className="dashboard-vereniging-todos-list mt-2.5 min-w-0 space-y-1"
            >
              {registrationNeeds.map((need) => {
                const href = registrationHref(need.athleteId);
                const busyKey = `coach-reg:${need.todoId}`;
                const text = (
                  <>
                    {need.athleteName}
                    <span className="ml-1 font-normal text-app-muted">
                      · {need.competitionName}
                    </span>
                    <span
                      className={`ml-1 font-normal ${dueToneClass(need.dueTone)}`}
                    >
                      · {need.dueLabel}
                    </span>
                  </>
                );
                return (
                  <li
                    key={busyKey}
                    className="flex min-w-0 items-center gap-1"
                  >
                    {href ? (
                      <Link
                        href={href}
                        className={`${registrationTextClass} hover:text-app-accent`}
                      >
                        {text}
                      </Link>
                    ) : (
                      <p className={registrationTextClass}>{text}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDismissRegistration(need.todoId)}
                      disabled={busyId === busyKey}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-app-subtle transition hover:bg-rose-500/10 hover:text-rose-400 app-focus-ring disabled:opacity-50"
                      aria-label={`Negeren: ${need.athleteName} · ${need.competitionName}`}
                      title="Negeren"
                    >
                      <X className="h-4 w-4" strokeWidth={2.5} />
                    </button>
                  </li>
                );
              })}
              {items.map((item) =>
                item.kind === "name_link_suggestion" ? (
                  <li
                    key={item.id}
                    className="flex min-w-0 items-center gap-2 py-1"
                  >
                    <p className="min-w-0 flex-1 text-[12px] font-medium leading-snug text-app-text">
                      <span className="text-app-muted">Is </span>
                      {item.suggestedClubName}
                      <span className="text-app-muted"> → </span>
                      {item.athleteName}
                      <span className="text-app-muted">?</span>
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void onAccept(item)}
                        disabled={busyId === item.id}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-emerald-400 transition hover:bg-emerald-500/10 app-focus-ring disabled:opacity-50"
                        aria-label={`Koppel ${item.suggestedClubName} aan ${item.athleteName}`}
                        title="Koppelen"
                      >
                        <Check className="h-5 w-5" strokeWidth={2.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDismiss(item)}
                        disabled={busyId === item.id}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-rose-400 transition hover:bg-rose-500/10 app-focus-ring disabled:opacity-50"
                        aria-label={`Negeren: ${item.athleteName}`}
                        title="Negeren"
                      >
                        <X className="h-5 w-5" strokeWidth={2.5} />
                      </button>
                    </div>
                  </li>
                ) : (
                  <li
                    key={item.id}
                    className="flex min-w-0 items-center gap-1"
                  >
                    <Link
                      href={todoHref(item)}
                      className={
                        item.kind === "custom"
                          ? "min-h-11 min-w-0 flex-1 break-words py-2 text-[12px] font-medium leading-snug text-app-text hover:text-app-accent sm:min-h-0 sm:py-0"
                          : "min-h-11 min-w-0 flex-1 truncate py-2 text-[12px] font-medium leading-tight text-app-text hover:text-app-accent sm:min-h-0 sm:py-0"
                      }
                    >
                      {item.kind === "custom" ? (
                        <CustomTodoLabel item={item} />
                      ) : (
                        <>
                          {item.athleteName}
                          <span className="ml-1 font-normal text-app-muted">
                            · {item.detail}
                          </span>
                        </>
                      )}
                    </Link>
                    <button
                      type="button"
                      onClick={() => void onDismiss(item)}
                      disabled={busyId === item.id}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-app-subtle transition hover:bg-rose-500/10 hover:text-rose-400 app-focus-ring disabled:opacity-50"
                      aria-label={dismissLabel(item)}
                      title="Negeren"
                    >
                      <X className="h-4 w-4" strokeWidth={2.5} />
                    </button>
                  </li>
                ),
              )}
            </ul>
          )
        ) : null}
      </div>

      {clubReady ? (
        composerOpen ? (
          <form
            onSubmit={(event) => void onCreateCustom(event)}
            className="mt-2 min-w-0 rounded-xl border border-app-border bg-app-surface-muted p-3"
          >
            <label
              htmlFor="vereniging-todo-text"
              className="mb-1.5 block text-[11px] font-medium text-app-muted"
            >
              Nieuwe vereniging to-do
            </label>
            <input
              id="vereniging-todo-text"
              type="text"
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
              placeholder="Bijv. lidmaatschap checken…"
              className="ui-auth-input min-h-[44px] w-full px-3 py-2.5 text-[13px]"
              autoFocus
              disabled={savingCustom}
            />
            <label htmlFor="vereniging-todo-area" className="sr-only">
              Categorie
            </label>
            <select
              id="vereniging-todo-area"
              value={draftArea}
              onChange={(event) => {
                const next = event.target.value;
                if (
                  next === "algemeen" ||
                  next === "coaching" ||
                  next === "vereniging"
                ) {
                  setDraftArea(next);
                }
              }}
              className="ui-auth-input mt-2 min-h-[44px] w-full px-3 py-2.5 text-[13px]"
              aria-label="Categorie"
              disabled={savingCustom}
            >
              {CUSTOM_VERENIGING_TODO_AREAS.map((area) => (
                <option key={area} value={area}>
                  {CUSTOM_VERENIGING_TODO_AREA_LABELS[area]}
                </option>
              ))}
            </select>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <button
                type="submit"
                disabled={savingCustom || !draftText.trim()}
                className="app-btn-primary min-h-[44px] disabled:opacity-50"
              >
                {savingCustom ? "Opslaan…" : "Toevoegen"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setComposerOpen(false);
                  resetComposer();
                }}
                className="app-btn-secondary min-h-[44px]"
              >
                Annuleren
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-app-border bg-app-surface-muted px-3 text-[13px] font-semibold text-app-text transition hover:border-app-border-strong hover:bg-app-surface app-focus-ring sm:w-auto"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            To-do toevoegen
          </button>
        )
      ) : null}
    </div>
  );
}
