import { supabase } from "@/lib/supabaseClient";

export type CoachFormQuestionType = "multiple_choice" | "open_text" | "slider";

export function isOptionListQuestionType(questionType: CoachFormQuestionType): boolean {
  return questionType === "multiple_choice" || questionType === "slider";
}
export type CoachFormAudience = "all" | "selected";
export type CoachFormRecipientStatus = "pending" | "dismissed" | "completed";

/** Shown when the coach leaves the title empty (DB stores ""). */
export function coachFormDisplayTitle(title: string | null | undefined): string {
  const trimmed = (title ?? "").trim();
  return trimmed || "Vragenlijst";
}

export type CoachFormQuestionDraft = {
  localId: string;
  questionType: CoachFormQuestionType;
  prompt: string;
  options: string[];
};

export type CoachAthleteOption = {
  id: string;
  full_name: string | null;
};

export type CoachFormSummary = {
  id: string;
  title: string;
  audience: CoachFormAudience;
  is_anonymous: boolean;
  published_at: string;
  recipient_count: number;
  completed_count: number;
};

export type CoachFormQuestion = {
  id: string;
  sort_order: number;
  question_type: CoachFormQuestionType;
  prompt: string;
  options: { id: string; sort_order: number; label: string }[];
};

export type AthletePendingForm = {
  formId: string;
  title: string;
  recipientId: string;
  isAnonymous: boolean;
  questions: CoachFormQuestion[];
};

export type CoachFormResponseRow = {
  rowKey: string;
  athleteId: string | null;
  athleteName: string;
  status: CoachFormRecipientStatus;
  completedAt: string | null;
  answers: {
    questionId: string;
    prompt: string;
    questionType: CoachFormQuestionType;
    optionLabel: string | null;
    answerText: string | null;
  }[];
};

function newLocalId() {
  return `q-${Math.random().toString(36).slice(2, 10)}`;
}

function filledMultipleChoiceOptions(options: string[]): string[] {
  return options.map((option) => option.trim()).filter(Boolean);
}

function isBlankQuestionDraft(question: CoachFormQuestionDraft): boolean {
  if (question.prompt.trim().length > 0) {
    return false;
  }
  if (isOptionListQuestionType(question.questionType)) {
    return filledMultipleChoiceOptions(question.options).length === 0;
  }
  return true;
}

export function createEmptyQuestion(
  questionType: CoachFormQuestionType = "open_text",
): CoachFormQuestionDraft {
  return {
    localId: newLocalId(),
    questionType,
    prompt: "",
    options: isOptionListQuestionType(questionType) ? ["", ""] : [],
  };
}

export async function loadCoachAthletesForForm(
  coachId: string,
): Promise<CoachAthleteOption[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("role", "atleet")
    .eq("coach_id", coachId)
    .order("full_name");

  if (error) {
    return [];
  }

  return (data || []) as CoachAthleteOption[];
}

export async function publishCoachForm(input: {
  coachId: string;
  title: string;
  audience: CoachFormAudience;
  isAnonymous?: boolean;
  athleteIds?: string[];
  questions: CoachFormQuestionDraft[];
}): Promise<{ formId: string | null; sent: number; error: string | null }> {
  const title = input.title.trim();

  const drafts = input.questions.filter((question) => !isBlankQuestionDraft(question));

  if (!drafts.length) {
    return { formId: null, sent: 0, error: "Voeg minstens één vraag toe." };
  }

  for (const draft of drafts) {
    const prompt = draft.prompt.trim();
    if (!prompt) {
      return {
        formId: null,
        sent: 0,
        error: "Vul bij elke vraag de vraagtekst in.",
      };
    }
    if (isOptionListQuestionType(draft.questionType)) {
      const options = filledMultipleChoiceOptions(draft.options);
      if (options.length < 2) {
        return {
          formId: null,
          sent: 0,
          error:
            draft.questionType === "slider"
              ? "Slidervragen hebben minstens twee opties nodig."
              : "Meerkeuzevragen hebben minstens twee opties nodig.",
        };
      }
    }
  }

  const questions = drafts.map((question) => ({
    ...question,
    prompt: question.prompt.trim(),
    options: isOptionListQuestionType(question.questionType)
      ? filledMultipleChoiceOptions(question.options)
      : [],
  }));

  let athleteIds = input.athleteIds?.filter(Boolean) || [];
  if (input.audience === "all") {
    const athletes = await loadCoachAthletesForForm(input.coachId);
    athleteIds = athletes.map((row) => row.id);
  }

  if (!athleteIds.length) {
    return { formId: null, sent: 0, error: "Geen atleten geselecteerd." };
  }

  const { data: formRow, error: formError } = await supabase
    .from("coach_forms")
    .insert({
      coach_id: input.coachId,
      title,
      audience: input.audience,
      is_anonymous: Boolean(input.isAnonymous),
    })
    .select("id")
    .single();

  if (formError || !formRow?.id) {
    return { formId: null, sent: 0, error: formError?.message || "Formulier opslaan mislukt." };
  }

  const formId = formRow.id as string;

  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index];
    const { data: questionRow, error: questionError } = await supabase
      .from("coach_form_questions")
      .insert({
        form_id: formId,
        sort_order: index,
        question_type: question.questionType,
        prompt: question.prompt,
      })
      .select("id")
      .single();

    if (questionError || !questionRow?.id) {
      return {
        formId,
        sent: 0,
        error: questionError?.message || "Vraag opslaan mislukt.",
      };
    }

    if (isOptionListQuestionType(question.questionType)) {
      const optionRows = question.options.map((label, optionIndex) => ({
        question_id: questionRow.id,
        sort_order: optionIndex,
        label,
      }));

      const { error: optionsError } = await supabase
        .from("coach_form_question_options")
        .insert(optionRows);

      if (optionsError) {
        return { formId, sent: 0, error: optionsError.message };
      }
    }
  }

  const recipientRows = athleteIds.map((athleteId) => ({
    form_id: formId,
    athlete_id: athleteId,
    status: "pending" as const,
  }));

  const { error: recipientsError } = await supabase
    .from("coach_form_recipients")
    .insert(recipientRows);

  if (recipientsError) {
    return { formId, sent: 0, error: recipientsError.message };
  }

  return { formId, sent: recipientRows.length, error: null };
}

export async function loadCoachFormSummaries(
  coachId: string,
): Promise<CoachFormSummary[]> {
  const { data: forms, error } = await supabase
    .from("coach_forms")
    .select("id, title, audience, is_anonymous, published_at")
    .eq("coach_id", coachId)
    .order("published_at", { ascending: false })
    .limit(30);

  if (error || !forms?.length) {
    return [];
  }

  const formIds = forms.map((row) => row.id);

  const { data: recipients } = await supabase
    .from("coach_form_recipients")
    .select("form_id, status")
    .in("form_id", formIds);

  const counts = new Map<string, { total: number; completed: number }>();
  for (const row of recipients || []) {
    const current = counts.get(row.form_id) || { total: 0, completed: 0 };
    current.total += 1;
    if (row.status === "completed") {
      current.completed += 1;
    }
    counts.set(row.form_id, current);
  }

  return forms.map((row) => {
    const stats = counts.get(row.id) || { total: 0, completed: 0 };
    return {
      id: row.id,
      title: row.title,
      audience: row.audience as CoachFormAudience,
      is_anonymous: Boolean(row.is_anonymous),
      published_at: row.published_at,
      recipient_count: stats.total,
      completed_count: stats.completed,
    };
  });
}

type AnonymousSubmissionAnswerRow = {
  submission_index: number;
  question_id: string;
  option_id: string | null;
  answer_text: string | null;
  answered_at: string;
};

async function loadFormIsAnonymous(formId: string): Promise<boolean> {
  const { data } = await supabase
    .from("coach_forms")
    .select("is_anonymous")
    .eq("id", formId)
    .maybeSingle();

  return Boolean(data?.is_anonymous);
}

async function loadFormQuestions(formId: string): Promise<CoachFormQuestion[]> {
  const { data: questions } = await supabase
    .from("coach_form_questions")
    .select("id, sort_order, question_type, prompt")
    .eq("form_id", formId)
    .order("sort_order");

  if (!questions?.length) {
    return [];
  }

  const questionIds = questions.map((row) => row.id);

  const { data: options } = await supabase
    .from("coach_form_question_options")
    .select("id, question_id, sort_order, label")
    .in("question_id", questionIds)
    .order("sort_order");

  const optionsByQuestion = new Map<string, CoachFormQuestion["options"]>();
  for (const option of options || []) {
    const list = optionsByQuestion.get(option.question_id) || [];
    list.push({
      id: option.id,
      sort_order: option.sort_order,
      label: option.label,
    });
    optionsByQuestion.set(option.question_id, list);
  }

  return questions.map((row) => ({
    id: row.id,
    sort_order: row.sort_order,
    question_type: row.question_type as CoachFormQuestionType,
    prompt: row.prompt,
    options: optionsByQuestion.get(row.id) || [],
  }));
}

function buildAnswerPayload(
  questions: CoachFormQuestion[],
  answerByQuestion: Map<
    string,
  {
    option_id?: string | null;
    answer_text?: string | null;
  }
  >,
  optionLabelById: Map<string, string>,
) {
  return questions.map((question) => {
    const answer = answerByQuestion.get(question.id);
    return {
      questionId: question.id,
      prompt: question.prompt,
      questionType: question.question_type,
      optionLabel: answer?.option_id
        ? optionLabelById.get(answer.option_id) || null
        : null,
      answerText: answer?.answer_text || null,
    };
  });
}

export async function loadCoachFormResponses(
  formId: string,
): Promise<CoachFormResponseRow[]> {
  const [{ data: recipients }, questions, isAnonymous] = await Promise.all([
    supabase
      .from("coach_form_recipients")
      .select("athlete_id, status, completed_at")
      .eq("form_id", formId),
    loadFormQuestions(formId),
    loadFormIsAnonymous(formId),
  ]);

  if (!recipients?.length) {
    return [];
  }

  const optionLabelById = new Map<string, string>();
  for (const question of questions) {
    for (const option of question.options) {
      optionLabelById.set(option.id, option.label);
    }
  }

  if (isAnonymous) {
    const openRecipients = recipients.filter((row) => row.status !== "completed");
    const athleteIds = openRecipients.map((row) => row.athlete_id);

    const [{ data: profiles }, { data: anonymousRows, error: rpcError }] =
      await Promise.all([
        athleteIds.length
          ? supabase.from("profiles").select("id, full_name").in("id", athleteIds)
          : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
        supabase.rpc("get_coach_form_anonymous_submissions", {
          p_form_id: formId,
        }),
      ]);

    const profileMap = new Map(
      (profiles || []).map((row) => [row.id, row.full_name || "Atleet"]),
    );

    const namedRows: CoachFormResponseRow[] = openRecipients.map((recipient) => ({
      rowKey: recipient.athlete_id,
      athleteId: recipient.athlete_id,
      athleteName: profileMap.get(recipient.athlete_id) || "Atleet",
      status: recipient.status as CoachFormRecipientStatus,
      completedAt: recipient.completed_at,
      answers: [],
    }));

    if (rpcError) {
      return namedRows;
    }

    const rows = (anonymousRows || []) as AnonymousSubmissionAnswerRow[];
    const bySubmission = new Map<number, AnonymousSubmissionAnswerRow[]>();
    for (const row of rows) {
      const list = bySubmission.get(row.submission_index) || [];
      list.push(row);
      bySubmission.set(row.submission_index, list);
    }

    const anonymousRowsOut: CoachFormResponseRow[] = [...bySubmission.entries()]
      .sort(([a], [b]) => a - b)
      .map(([submissionIndex, submissionAnswers]) => {
        const answerByQuestion = new Map(
          submissionAnswers.map((answer) => [
            answer.question_id,
            {
              option_id: answer.option_id,
              answer_text: answer.answer_text,
            },
          ]),
        );
        const completedAt =
          submissionAnswers.reduce<string | null>((latest, answer) => {
            if (!latest || answer.answered_at > latest) {
              return answer.answered_at;
            }
            return latest;
          }, null);

        return {
          rowKey: `anonymous-${submissionIndex}`,
          athleteId: null,
          athleteName: `Anonieme inzending ${submissionIndex}`,
          status: "completed" as const,
          completedAt,
          answers: buildAnswerPayload(questions, answerByQuestion, optionLabelById),
        };
      });

    return [...namedRows, ...anonymousRowsOut];
  }

  const athleteIds = recipients.map((row) => row.athlete_id);

  const [{ data: profiles }, { data: answers }] = await Promise.all([
    supabase.from("profiles").select("id, full_name").in("id", athleteIds),
    supabase
      .from("coach_form_answers")
      .select("athlete_id, question_id, option_id, answer_text")
      .eq("form_id", formId),
  ]);

  const profileMap = new Map(
    (profiles || []).map((row) => [row.id, row.full_name || "Atleet"]),
  );

  const answersByAthlete = new Map<string, typeof answers>();
  for (const answer of answers || []) {
    const list = answersByAthlete.get(answer.athlete_id) || [];
    list.push(answer);
    answersByAthlete.set(answer.athlete_id, list);
  }

  return recipients.map((recipient) => {
    const athleteAnswers = answersByAthlete.get(recipient.athlete_id) || [];
    const answerByQuestion = new Map(
      athleteAnswers.map((row) => [row.question_id, row]),
    );

    return {
      rowKey: recipient.athlete_id,
      athleteId: recipient.athlete_id,
      athleteName: profileMap.get(recipient.athlete_id) || "Atleet",
      status: recipient.status as CoachFormRecipientStatus,
      completedAt: recipient.completed_at,
      answers: buildAnswerPayload(questions, answerByQuestion, optionLabelById),
    };
  });
}

export async function loadAthletePendingForm(
  athleteId: string,
): Promise<AthletePendingForm | null> {
  const { data: recipient } = await supabase
    .from("coach_form_recipients")
    .select("id, form_id, status")
    .eq("athlete_id", athleteId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!recipient?.form_id) {
    return null;
  }

  const { data: form } = await supabase
    .from("coach_forms")
    .select("id, title, is_anonymous")
    .eq("id", recipient.form_id)
    .maybeSingle();

  if (!form?.id) {
    return null;
  }

  const questions = await loadFormQuestions(form.id);

  return {
    formId: form.id,
    title: form.title,
    recipientId: recipient.id,
    isAnonymous: Boolean(form.is_anonymous),
    questions,
  };
}

export async function dismissAthleteCoachForm(
  athleteId: string,
  formId: string,
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from("coach_form_recipients")
    .update({
      status: "dismissed",
      dismissed_at: new Date().toISOString(),
    })
    .eq("form_id", formId)
    .eq("athlete_id", athleteId)
    .eq("status", "pending");

  return { error: error?.message || null };
}

export type AthleteFormAnswerInput = {
  questionId: string;
  questionType: CoachFormQuestionType;
  optionId?: string | null;
  answerText?: string | null;
};

export async function submitAthleteCoachForm(input: {
  athleteId: string;
  formId: string;
  answers: AthleteFormAnswerInput[];
}): Promise<{ error: string | null }> {
  const answerRows = input.answers.map((answer) => ({
    form_id: input.formId,
    question_id: answer.questionId,
    athlete_id: input.athleteId,
    option_id: isOptionListQuestionType(answer.questionType)
      ? answer.optionId || null
      : null,
    answer_text:
      answer.questionType === "open_text"
        ? (answer.answerText || "").trim() || null
        : null,
  }));

  const { error: answersError } = await supabase
    .from("coach_form_answers")
    .insert(answerRows);

  if (answersError) {
    return { error: answersError.message };
  }

  const { error: recipientError } = await supabase
    .from("coach_form_recipients")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .eq("form_id", input.formId)
    .eq("athlete_id", input.athleteId)
    .eq("status", "pending");

  return { error: recipientError?.message || null };
}

export async function retractCoachFormRecipient(input: {
  formId: string;
  athleteId: string;
}): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from("coach_form_recipients")
    .delete()
    .eq("form_id", input.formId)
    .eq("athlete_id", input.athleteId)
    .eq("status", "pending");

  return { error: error?.message || null };
}

export async function retractAllPendingCoachFormRecipients(
  formId: string,
): Promise<{ retracted: number; error: string | null }> {
  const { data, error } = await supabase
    .from("coach_form_recipients")
    .delete()
    .eq("form_id", formId)
    .eq("status", "pending")
    .select("id");

  if (error) {
    return { retracted: 0, error: error.message };
  }

  return { retracted: data?.length ?? 0, error: null };
}