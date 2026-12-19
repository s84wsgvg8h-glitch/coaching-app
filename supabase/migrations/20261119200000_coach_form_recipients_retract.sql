-- Allow coaches to retract (delete) pending form recipients only.

drop policy if exists "coach_form_recipients_coach_delete_pending" on public.coach_form_recipients;
create policy "coach_form_recipients_coach_delete_pending"
  on public.coach_form_recipients for delete
  using (
    public.coach_owns_coach_form(form_id)
    and public.is_coach_or_admin()
    and status = 'pending'
  );