alter table public.review_sessions
  add column anythingllm_thread_id text;

alter table public.review_sessions
  drop constraint review_sessions_status_check,
  add constraint review_sessions_status_check
    check (status = any (array['active'::text, 'ended'::text, 'completed'::text, 'abandoned'::text])),
  add constraint review_sessions_ended_requires_timestamp_check
    check (status <> 'ended' or ended_at is not null);

alter table public.messages
  add column sources jsonb not null default '[]'::jsonb,
  add column client_message_id uuid not null default gen_random_uuid(),
  add constraint messages_sources_array_check
    check (jsonb_typeof(sources) = 'array');

create unique index messages_session_user_client_message_uidx
  on public.messages (session_id, user_id, client_message_id);

alter table public.review_sessions enable row level security;
alter table public.messages enable row level security;

grant select, insert, update, delete on table public.review_sessions, public.messages to authenticated;
