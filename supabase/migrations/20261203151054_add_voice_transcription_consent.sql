alter table public.profiles add column if not exists voice_transcription_consent boolean not null default false;
alter table public.profiles enable row level security;
grant select, insert, update on table public.profiles to authenticated;