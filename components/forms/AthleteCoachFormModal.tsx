"use client";

import { useMemo, useState } from "react";
import { ClipboardList, X } from "lucide-react";
import {
  dismissAthleteCoachForm,
  submitAthleteCoachForm,
  type AthleteFormAnswerInput,
  coachFormDisplayTitle,
  type AthletePendingForm,
  isOptionListQuestionType,
} from "@/lib/coachForms";

type AthleteCoachFormModalProps = {
  athleteId: string;
  form: AthletePendingForm;
  onDone: () => void;
};

export default function AthleteCoachFormModal({
  athleteId,
  form,
  onDone,
}: AthleteCoachFormModalProps) {
  const [choiceAnswers, setChoiceAnswers] = useState<Record<string, string>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [error, setError] = useState("");

  const sortedQuestions = useMemo(
    () => [...form.questions].sort((a, b) => a.sort_order - b.sort_order),
    [form.questions],
  );

  async function handleDismiss() {
    setDismissing(true);
    const result = await dismissAthleteCoachForm(athleteId, form.formId);
    setDismissing(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onDone();
  }

  async function handleSubmit() {
    const answers: AthleteFormAnswerInput[] = [];

    for (const question of sortedQuestions) {
      if (isOptionListQuestionType(question.question_type)) {
        let optionId = choiceAnswers[question.id];
        if (!optionId && question.question_type === "slider") {
          const sortedOptions = [...question.options].sort(
            (a, b) => a.sort_order - b.sort_order,
          );
          optionId = sortedOptions[0]?.id;
        }
        if (!optionId) {
          setError("Beantwoord alle vragen om te versturen.");
          return;
        }
        answers.push({
          questionId: question.id,
          questionType: question.question_type,
          optionId,
        });
      } else {
        const text = (textAnswers[question.id] || "").trim();
        if (!text) {
          setError("Beantwoord alle vragen om te versturen.");
          return;
        }
        answers.push({
          questionId: question.id,
          questionType: "open_text",
          answerText: text,
        });
      }
    }

    setSubmitting(true);
    setError("");
    const result = await submitAthleteCoachForm({
      athleteId,
      formId: form.formId,
      answers,
    });
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    onDone();
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-[var(--app-overlay)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[90dvh] w-full min-w-0 max-w-lg flex-col overflow-hidden rounded-2xl border border-app-border bg-app-surface p-4 shadow-2xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3 border-b border-app-border pb-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <ClipboardList className="h-5 w-5 shrink-0 text-app-accent" />
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold text-app-text">
                {coachFormDisplayTitle(form.title)}
              </h2>
              <p className="text-sm text-app-muted">Formulier van je coach</p>
              {form.isAnonymous ? (
                <p className="mt-1 text-sm text-app-accent">
                  Je antwoorden zijn anoniem voor je coach.
                </p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDismiss()}
            disabled={dismissing || submitting}
            className="app-focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-app-border text-app-muted transition-colors hover:bg-app-surface-hover hover:text-app-text disabled:opacity-60"
            aria-label="Sluiten"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
          {sortedQuestions.map((question, index) => (
            <QuestionBlock key={question.id}>
              <p className="text-sm font-semibold text-app-text">
                {index + 1}. {question.prompt}
              </p>

              {question.question_type === "multiple_choice" ? (
                <div className="mt-3 space-y-2">
                  {question.options.map((option) => {
                    const selected = choiceAnswers[question.id] === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() =>
                          setChoiceAnswers((current) => ({
                            ...current,
                            [question.id]: option.id,
                          }))
                        }
                        className={`app-focus-ring flex min-h-[44px] w-full items-center rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                          selected
                            ? "border-app-accent bg-app-accent/10 text-app-text"
                            : "border-app-border bg-app-surface text-app-muted hover:bg-app-surface-hover"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : question.question_type === "slider" ? (
                <SliderQuestionInput
                  questionId={question.id}
                  options={[...question.options].sort(
                    (a, b) => a.sort_order - b.sort_order,
                  )}
                  selectedOptionId={choiceAnswers[question.id]}
                  onSelectOptionId={(optionId) =>
                    setChoiceAnswers((current) => ({
                      ...current,
                      [question.id]: optionId,
                    }))
                  }
                />
              ) : (
                <textarea
                  value={textAnswers[question.id] || ""}
                  onChange={(event) =>
                    setTextAnswers((current) => ({
                      ...current,
                      [question.id]: event.target.value,
                    }))
                  }
                  rows={4}
                  placeholder="Jouw antwoord"
                  className="mt-3 w-full rounded-xl border border-app-border bg-app-surface px-4 py-3 text-base text-app-text app-focus-ring md:text-sm"
                />
              )}
            </QuestionBlock>
          ))}

          {error ? <p className="text-sm text-app-destructive">{error}</p> : null}
        </div>

        <div className="mt-4 flex border-t border-app-border pt-4">
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || dismissing}
            className="app-btn-primary min-h-[44px] w-full disabled:opacity-60 sm:ml-auto sm:w-auto sm:min-w-[10rem]"
          >
            {submitting ? "Versturen..." : "Versturen"}
          </button>
        </div>
      </div>
    </div>
  );
}

function QuestionBlock({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-app-border bg-app-surface p-4">{children}</div>
  );
}

function SliderQuestionInput({
  questionId,
  options,
  selectedOptionId,
  onSelectOptionId,
}: {
  questionId: string;
  options: { id: string; label: string }[];
  selectedOptionId: string | undefined;
  onSelectOptionId: (optionId: string) => void;
}) {
  const resolvedOptionId = selectedOptionId ?? options[0]?.id ?? "";
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.id === resolvedOptionId),
  );
  const currentLabel = options[selectedIndex]?.label ?? "—";

  return (
    <div className="mt-3 space-y-3">
      <p className="min-h-[1.25rem] text-center text-sm font-semibold text-app-text">
        {currentLabel}
      </p>
      <input
        id={`slider-${questionId}`}
        type="range"
        min={0}
        max={Math.max(0, options.length - 1)}
        step={1}
        value={selectedIndex}
        onChange={(event) => {
          const index = Number(event.target.value);
          const option = options[index];
          if (option) {
            onSelectOptionId(option.id);
          }
        }}
        className="coach-form-slider app-focus-ring h-11 w-full min-h-[44px] cursor-pointer accent-[var(--app-accent)]"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, options.length - 1)}
        aria-valuenow={selectedIndex}
        aria-valuetext={currentLabel}
      />
      <div className="flex justify-between gap-2 text-[11px] font-medium text-app-muted">
        <span className="min-w-0 truncate text-left">{options[0]?.label}</span>
        <span className="min-w-0 truncate text-right">
          {options[options.length - 1]?.label}
        </span>
      </div>
    </div>
  );
}