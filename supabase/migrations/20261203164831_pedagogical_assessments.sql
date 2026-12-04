-- Persist pedagogical question metadata without exposing answer keys or rubrics
-- through the existing owner-readable assessments table. The encrypted payload
-- is only decoded by server routes.
alter table public.assessments
  add column if not exists question_type text,
  add column if not exists client_assessment_id uuid not null default gen_random_uuid(),
  add column if not exists question_payload jsonb,
  add column if not exists answer text,
  add column if not exists assessment_result jsonb;

alter table public.assessments
  add constraint assessments_question_type_check
  check (question_type is null or question_type in ('mcq', 'open'));

create unique index if not exists assessments_user_client_assessment_key
  on public.assessments(user_id, client_assessment_id);

alter table public.review_sessions
  add column if not exists mode_settings jsonb not null default '{}'::jsonb;

alter table public.messages
  add column if not exists assessment_question jsonb;

grant select, insert, update, delete on public.assessments to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
