-- Coach forms: questionnaires sent to athletes (chat + app prompt)

create table if not exists public.coach_forms (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  audience text not null check (audience in ('all', 'selected')),
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists coach_forms_coach_published_idx
  on public.coach_forms (coach_id, published_at desc);

create table if not exists public.coach_form_questions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.coach_forms(id) on delete cascade,
  sort_order int not null,
  question_type text not null check (question_type in ('multiple_choice', 'open_text')),
  prompt text not null,
  constraint coach_form_questions_prompt_nonempty check (char_length(trim(prompt)) > 0)
);

create index if not exists coach_form_questions_form_idx
  on public.coach_form_questions (form_id, sort_order);

create table if not exists public.coach_form_question_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.coach_form_questions(id) on delete cascade,
  sort_order int not null,
  label text not null,
  constraint coach_form_question_options_label_nonempty check (char_length(trim(label)) > 0)
);

create index if not exists coach_form_question_options_question_idx
  on public.coach_form_question_options (question_id, sort_order);

create table if not exists public.coach_form_recipients (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.coach_forms(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'dismissed', 'completed')),
  dismissed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (form_id, athlete_id)
);

create index if not exists coach_form_recipients_athlete_status_idx
  on public.coach_form_recipients (athlete_id, status, created_at desc);

create table if not exists public.coach_form_answers (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.coach_forms(id) on delete cascade,
  question_id uuid not null references public.coach_form_questions(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  option_id uuid references public.coach_form_question_options(id) on delete set null,
  answer_text text,
  created_at timestamptz not null default now(),
  unique (question_id, athlete_id)
);

create index if not exists coach_form_answers_form_athlete_idx
  on public.coach_form_answers (form_id, athlete_id);

alter table public.coach_forms enable row level security;
alter table public.coach_form_questions enable row level security;
alter table public.coach_form_question_options enable row level security;
alter table public.coach_form_recipients enable row level security;
alter table public.coach_form_answers enable row level security;

create or replace function public.coach_owns_athlete_profile(p_athlete_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.profiles athlete
    where athlete.id = p_athlete_id
      and athlete.coach_id = auth.uid()
      and athlete.role = 'atleet'
  );
$$;

grant execute on function public.coach_owns_athlete_profile(uuid) to authenticated;

-- coach_forms
drop policy if exists "coach_forms_coach_select" on public.coach_forms;
create policy "coach_forms_coach_select"
  on public.coach_forms for select
  using (
    coach_id = auth.uid()
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_forms_athlete_select" on public.coach_forms;
create policy "coach_forms_athlete_select"
  on public.coach_forms for select
  using (
    exists (
      select 1
      from public.coach_form_recipients r
      where r.form_id = coach_forms.id
        and r.athlete_id = auth.uid()
    )
  );

drop policy if exists "coach_forms_coach_insert" on public.coach_forms;
create policy "coach_forms_coach_insert"
  on public.coach_forms for insert
  with check (
    coach_id = auth.uid()
    and public.is_coach_or_admin()
  );

-- coach_form_questions
drop policy if exists "coach_form_questions_coach_select" on public.coach_form_questions;
create policy "coach_form_questions_coach_select"
  on public.coach_form_questions for select
  using (
    exists (
      select 1 from public.coach_forms f
      where f.id = coach_form_questions.form_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_questions_athlete_select" on public.coach_form_questions;
create policy "coach_form_questions_athlete_select"
  on public.coach_form_questions for select
  using (
    exists (
      select 1
      from public.coach_form_recipients r
      where r.form_id = coach_form_questions.form_id
        and r.athlete_id = auth.uid()
    )
  );

drop policy if exists "coach_form_questions_coach_insert" on public.coach_form_questions;
create policy "coach_form_questions_coach_insert"
  on public.coach_form_questions for insert
  with check (
    exists (
      select 1 from public.coach_forms f
      where f.id = coach_form_questions.form_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

-- coach_form_question_options
drop policy if exists "coach_form_question_options_coach_select" on public.coach_form_question_options;
create policy "coach_form_question_options_coach_select"
  on public.coach_form_question_options for select
  using (
    exists (
      select 1
      from public.coach_form_questions q
      join public.coach_forms f on f.id = q.form_id
      where q.id = coach_form_question_options.question_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_question_options_athlete_select" on public.coach_form_question_options;
create policy "coach_form_question_options_athlete_select"
  on public.coach_form_question_options for select
  using (
    exists (
      select 1
      from public.coach_form_questions q
      join public.coach_form_recipients r on r.form_id = q.form_id
      where q.id = coach_form_question_options.question_id
        and r.athlete_id = auth.uid()
    )
  );

drop policy if exists "coach_form_question_options_coach_insert" on public.coach_form_question_options;
create policy "coach_form_question_options_coach_insert"
  on public.coach_form_question_options for insert
  with check (
    exists (
      select 1
      from public.coach_form_questions q
      join public.coach_forms f on f.id = q.form_id
      where q.id = coach_form_question_options.question_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

-- coach_form_recipients
drop policy if exists "coach_form_recipients_coach_select" on public.coach_form_recipients;
create policy "coach_form_recipients_coach_select"
  on public.coach_form_recipients for select
  using (
    exists (
      select 1 from public.coach_forms f
      where f.id = coach_form_recipients.form_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_recipients_athlete_select" on public.coach_form_recipients;
create policy "coach_form_recipients_athlete_select"
  on public.coach_form_recipients for select
  using (athlete_id = auth.uid());

drop policy if exists "coach_form_recipients_coach_insert" on public.coach_form_recipients;
create policy "coach_form_recipients_coach_insert"
  on public.coach_form_recipients for insert
  with check (
    exists (
      select 1 from public.coach_forms f
      where f.id = coach_form_recipients.form_id
        and f.coach_id = auth.uid()
    )
    and public.coach_owns_athlete_profile(coach_form_recipients.athlete_id)
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_recipients_athlete_update" on public.coach_form_recipients;
create policy "coach_form_recipients_athlete_update"
  on public.coach_form_recipients for update
  using (athlete_id = auth.uid())
  with check (athlete_id = auth.uid());

-- coach_form_answers
drop policy if exists "coach_form_answers_coach_select" on public.coach_form_answers;
create policy "coach_form_answers_coach_select"
  on public.coach_form_answers for select
  using (
    exists (
      select 1 from public.coach_forms f
      where f.id = coach_form_answers.form_id
        and f.coach_id = auth.uid()
    )
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_answers_athlete_select" on public.coach_form_answers;
create policy "coach_form_answers_athlete_select"
  on public.coach_form_answers for select
  using (athlete_id = auth.uid());

drop policy if exists "coach_form_answers_athlete_insert" on public.coach_form_answers;
create policy "coach_form_answers_athlete_insert"
  on public.coach_form_answers for insert
  with check (
    athlete_id = auth.uid()
    and exists (
      select 1
      from public.coach_form_recipients r
      where r.form_id = coach_form_answers.form_id
        and r.athlete_id = auth.uid()
        and r.status = 'pending'
    )
  );