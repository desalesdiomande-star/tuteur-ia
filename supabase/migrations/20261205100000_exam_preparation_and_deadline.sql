alter table public.review_sessions
  alter column started_at drop not null,
  add column if not exists deadline timestamptz;

alter table public.review_sessions
  drop constraint if exists review_sessions_exam_clock_check;
alter table public.review_sessions
  add constraint review_sessions_exam_clock_check
  check (deadline is null or (started_at is not null and deadline > started_at));

grant select, insert, update, delete on public.review_sessions to authenticated;

comment on column public.review_sessions.started_at is
  'Session start timestamp; for exams this is set only after all selected questions have been prepared.';
comment on column public.review_sessions.deadline is
  'Server-side exam deadline; null until the exam starts.';
