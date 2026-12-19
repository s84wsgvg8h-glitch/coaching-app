-- Allow slider as a coach form question type (options stored in coach_form_question_options).

alter table public.coach_form_questions
  drop constraint if exists coach_form_questions_question_type_check;

alter table public.coach_form_questions
  add constraint coach_form_questions_question_type_check
  check (question_type in ('multiple_choice', 'open_text', 'slider'));