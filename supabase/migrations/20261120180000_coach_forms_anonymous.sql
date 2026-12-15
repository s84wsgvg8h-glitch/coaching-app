-- Anonymous coach forms: coaches cannot read answer rows with athlete identity.

alter table public.coach_forms
  add column if not exists is_anonymous boolean not null default false;

create or replace function public.coach_can_read_named_form_answers(p_form_id uuid)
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
      and not f.is_anonymous
  );
$$;

grant execute on function public.coach_can_read_named_form_answers(uuid) to authenticated;

drop policy if exists "coach_form_answers_coach_select" on public.coach_form_answers;
create policy "coach_form_answers_coach_select"
  on public.coach_form_answers for select
  using (
    public.coach_can_read_named_form_answers(form_id)
    and public.is_coach_or_admin()
  );

create or replace function public.get_coach_form_anonymous_submissions(p_form_id uuid)
returns table (
  submission_index int,
  question_id uuid,
  option_id uuid,
  answer_text text,
  answered_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  with access_check as (
    select f.id
    from public.coach_forms f
    where f.id = p_form_id
      and f.coach_id = auth.uid()
      and f.is_anonymous
      and public.is_coach_or_admin()
  ),
  athlete_order as (
    select
      a.athlete_id,
      min(a.created_at) as first_at
    from public.coach_form_answers a
    inner join access_check ac on ac.id = a.form_id
    where a.form_id = p_form_id
    group by a.athlete_id
  ),
  numbered as (
    select
      athlete_id,
      row_number() over (order by first_at, athlete_id)::int as submission_index
    from athlete_order
  )
  select
    n.submission_index,
    a.question_id,
    a.option_id,
    a.answer_text,
    a.created_at as answered_at
  from public.coach_form_answers a
  inner join numbered n on n.athlete_id = a.athlete_id
  where a.form_id = p_form_id;
$$;

grant execute on function public.get_coach_form_anonymous_submissions(uuid) to authenticated;