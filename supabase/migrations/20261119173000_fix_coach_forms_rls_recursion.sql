-- Break coach_forms <-> coach_form_recipients RLS cycles (42P17 infinite recursion).

create or replace function public.coach_owns_coach_form(p_form_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.coach_forms f
    where f.id = p_form_id
      and f.coach_id = auth.uid()
  );
$$;

create or replace function public.athlete_is_coach_form_recipient(p_form_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.coach_form_recipients r
    where r.form_id = p_form_id
      and r.athlete_id = auth.uid()
  );
$$;

create or replace function public.coach_owns_coach_form_question(p_question_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.coach_form_questions q
    join public.coach_forms f on f.id = q.form_id
    where q.id = p_question_id
      and f.coach_id = auth.uid()
  );
$$;

create or replace function public.athlete_has_coach_form_question(p_question_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.coach_form_questions q
    join public.coach_form_recipients r on r.form_id = q.form_id
    where q.id = p_question_id
      and r.athlete_id = auth.uid()
  );
$$;

create or replace function public.coach_form_recipient_pending(p_form_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.coach_form_recipients r
    where r.form_id = p_form_id
      and r.athlete_id = auth.uid()
      and r.status = 'pending'
  );
$$;

grant execute on function public.coach_owns_coach_form(uuid) to authenticated;
grant execute on function public.athlete_is_coach_form_recipient(uuid) to authenticated;
grant execute on function public.coach_owns_coach_form_question(uuid) to authenticated;
grant execute on function public.athlete_has_coach_form_question(uuid) to authenticated;
grant execute on function public.coach_form_recipient_pending(uuid) to authenticated;

-- coach_forms
drop policy if exists "coach_forms_athlete_select" on public.coach_forms;
create policy "coach_forms_athlete_select"
  on public.coach_forms for select
  using (public.athlete_is_coach_form_recipient(id));

-- coach_form_questions
drop policy if exists "coach_form_questions_coach_select" on public.coach_form_questions;
create policy "coach_form_questions_coach_select"
  on public.coach_form_questions for select
  using (
    public.coach_owns_coach_form(form_id)
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_questions_athlete_select" on public.coach_form_questions;
create policy "coach_form_questions_athlete_select"
  on public.coach_form_questions for select
  using (public.athlete_is_coach_form_recipient(form_id));

drop policy if exists "coach_form_questions_coach_insert" on public.coach_form_questions;
create policy "coach_form_questions_coach_insert"
  on public.coach_form_questions for insert
  with check (
    public.coach_owns_coach_form(form_id)
    and public.is_coach_or_admin()
  );

-- coach_form_question_options
drop policy if exists "coach_form_question_options_coach_select" on public.coach_form_question_options;
create policy "coach_form_question_options_coach_select"
  on public.coach_form_question_options for select
  using (
    public.coach_owns_coach_form_question(question_id)
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_question_options_athlete_select" on public.coach_form_question_options;
create policy "coach_form_question_options_athlete_select"
  on public.coach_form_question_options for select
  using (public.athlete_has_coach_form_question(question_id));

drop policy if exists "coach_form_question_options_coach_insert" on public.coach_form_question_options;
create policy "coach_form_question_options_coach_insert"
  on public.coach_form_question_options for insert
  with check (
    public.coach_owns_coach_form_question(question_id)
    and public.is_coach_or_admin()
  );

-- coach_form_recipients
drop policy if exists "coach_form_recipients_coach_select" on public.coach_form_recipients;
create policy "coach_form_recipients_coach_select"
  on public.coach_form_recipients for select
  using (
    public.coach_owns_coach_form(form_id)
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_recipients_coach_insert" on public.coach_form_recipients;
create policy "coach_form_recipients_coach_insert"
  on public.coach_form_recipients for insert
  with check (
    public.coach_owns_coach_form(form_id)
    and public.coach_owns_athlete_profile(athlete_id)
    and public.is_coach_or_admin()
  );

-- coach_form_answers
drop policy if exists "coach_form_answers_coach_select" on public.coach_form_answers;
create policy "coach_form_answers_coach_select"
  on public.coach_form_answers for select
  using (
    public.coach_owns_coach_form(form_id)
    and public.is_coach_or_admin()
  );

drop policy if exists "coach_form_answers_athlete_insert" on public.coach_form_answers;
create policy "coach_form_answers_athlete_insert"
  on public.coach_form_answers for insert
  with check (
    athlete_id = auth.uid()
    and public.coach_form_recipient_pending(form_id)
  );