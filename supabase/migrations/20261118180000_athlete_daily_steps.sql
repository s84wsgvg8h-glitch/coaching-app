-- Daily step counts synced from Apple Health (Capacitor HealthKit) / Health Connect.
-- Required for Profile → Apple Health step tracking.

create table if not exists public.athlete_daily_steps (
  athlete_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  steps integer not null check (steps >= 0),
  source text not null default 'apple_health'
    check (source in ('apple_health', 'health_connect', 'manual')),
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, day)
);

create index if not exists athlete_daily_steps_athlete_day_desc_idx
  on public.athlete_daily_steps (athlete_id, day desc);

comment on table public.athlete_daily_steps is
  'Daily step totals synced from Apple Health / Health Connect via the native Capacitor app.';

alter table public.athlete_daily_steps enable row level security;

drop policy if exists "athlete_daily_steps_select_scoped" on public.athlete_daily_steps;
create policy "athlete_daily_steps_select_scoped"
  on public.athlete_daily_steps for select
  using (
    public.is_admin()
    or auth.uid() = athlete_id
    or exists (
      select 1 from public.profiles p
      where p.id = athlete_daily_steps.athlete_id
        and p.coach_id = auth.uid()
    )
  );

drop policy if exists "athlete_daily_steps_insert_own" on public.athlete_daily_steps;
create policy "athlete_daily_steps_insert_own"
  on public.athlete_daily_steps for insert
  with check (
    public.is_admin()
    or auth.uid() = athlete_id
  );

drop policy if exists "athlete_daily_steps_update_own" on public.athlete_daily_steps;
create policy "athlete_daily_steps_update_own"
  on public.athlete_daily_steps for update
  using (
    public.is_admin()
    or auth.uid() = athlete_id
  )
  with check (
    public.is_admin()
    or auth.uid() = athlete_id
  );

drop policy if exists "athlete_daily_steps_delete_own" on public.athlete_daily_steps;
create policy "athlete_daily_steps_delete_own"
  on public.athlete_daily_steps for delete
  using (
    public.is_admin()
    or auth.uid() = athlete_id
  );

grant select, insert, update, delete on public.athlete_daily_steps to authenticated;
