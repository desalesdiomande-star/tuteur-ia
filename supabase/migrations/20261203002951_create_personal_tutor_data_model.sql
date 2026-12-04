
begin;

do $$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users is unavailable';
  end if;
  if not exists (select 1 from storage.buckets where id = 'coursematerials' and public = false) then
    raise exception 'Expected existing private bucket coursematerials; no bucket was created or changed';
  end if;
end $$;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null,
  title text not null check (length(btrim(title)) > 0),
  order_index integer not null default 0 check (order_index >= 0),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade
);

create table public.concepts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chapter_id uuid not null,
  title text not null check (length(btrim(title)) > 0),
  description text,
  order_index integer not null default 0 check (order_index >= 0),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (chapter_id, user_id) references public.chapters(id, user_id) on delete cascade
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null,
  chapter_id uuid,
  storage_path text not null check (length(btrim(storage_path)) > 0),
  sha256 char(64) not null check (sha256 ~ '^[0-9A-Fa-f]{64}$'),
  file_name text not null check (length(btrim(file_name)) > 0),
  mime_type text,
  status text not null default 'pending'
    check (status in ('pending','processing','ready','failed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade,
  foreign key (chapter_id, user_id) references public.chapters(id, user_id) on delete cascade,
  check (storage_path !~ '(^/|\.\.)')
);

create table public.review_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid,
  mode text not null check (mode in ('comprendre','réviser','quiz','examen','ciblé')),
  status text not null default 'active' check (status in ('active','completed','abandoned')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade,
  check (ended_at is null or ended_at >= started_at),
  check ((status = 'active' and ended_at is null) or (status <> 'active'))
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  sequence_no integer not null check (sequence_no > 0),
  role text not null check (role in ('user','assistant')),
  content text not null check (length(btrim(content)) > 0),
  created_at timestamptz not null default now(),
  unique (session_id, sequence_no),
  foreign key (session_id, user_id) references public.review_sessions(id, user_id) on delete cascade
);

create table public.session_concepts (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  concept_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (session_id, concept_id),
  foreign key (session_id, user_id) references public.review_sessions(id, user_id) on delete cascade,
  foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid,
  subject_id uuid not null,
  assessment_type text not null check (assessment_type in ('quiz','examen','autoévaluation','diagnostic')),
  score numeric(5,2) check (score between 0 and 100),
  assessed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (session_id, user_id) references public.review_sessions(id, user_id) on delete cascade,
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade
);

create table public.assessment_concepts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_id uuid not null,
  concept_id uuid not null,
  score numeric(5,2) not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  unique (assessment_id, concept_id),
  foreign key (assessment_id, user_id) references public.assessments(id, user_id) on delete cascade,
  foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade
);

create table public.concept_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  concept_id uuid not null,
  mastery_score numeric(5,2) not null check (mastery_score between 0 and 100),
  assessment_count integer not null check (assessment_count > 0),
  updated_at timestamptz not null default now(),
  unique (user_id, concept_id),
  foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade
);

create table public.pedagogical_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid,
  memory_type text not null check (memory_type in ('preference','strength','difficulty','goal','note')),
  content text not null check (length(btrim(content)) > 0),
  confidence numeric(4,3) check (confidence between 0 and 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade
);

create table public.review_schedule (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  concept_id uuid not null,
  due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','completed','skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade
);

create table public.document_concepts (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null,
  concept_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (document_id, concept_id),
  foreign key (document_id, user_id) references public.documents(id, user_id) on delete cascade,
  foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade
);

create index chapters_subject_user_idx on public.chapters(subject_id, user_id);
create index concepts_chapter_user_idx on public.concepts(chapter_id, user_id);
create index documents_subject_user_idx on public.documents(subject_id, user_id);
create index documents_chapter_user_idx on public.documents(chapter_id, user_id);
create index review_sessions_subject_user_idx on public.review_sessions(subject_id, user_id);
create index messages_user_session_idx on public.messages(user_id, session_id);
create index session_concepts_user_concept_idx on public.session_concepts(user_id, concept_id);
create index assessments_user_session_idx on public.assessments(user_id, session_id);
create index assessments_subject_user_idx on public.assessments(subject_id, user_id);
create index assessment_concepts_user_concept_idx on public.assessment_concepts(user_id, concept_id);
create index pedagogical_memories_subject_user_idx on public.pedagogical_memories(subject_id, user_id);
create index review_schedule_user_due_idx on public.review_schedule(user_id, due_at);
create index review_schedule_concept_user_idx on public.review_schedule(concept_id, user_id);
create index document_concepts_user_concept_idx on public.document_concepts(user_id, concept_id);

do $$
declare
  t text;
  cmd text;
begin
  foreach t in array array[
    'profiles','subjects','chapters','concepts','documents','review_sessions',
    'messages','session_concepts','assessments','assessment_concepts',
    'concept_progress','pedagogical_memories','review_schedule','document_concepts'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_owner', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_owner', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_owner', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_owner', t);
  end loop;
end $$;

revoke insert, update, delete on table public.concept_progress from authenticated;
grant select on table public.concept_progress to authenticated;

create or replace function public.refresh_concept_progress(p_user_id uuid, p_concept_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.concept_progress (user_id, concept_id, mastery_score, assessment_count, updated_at)
  select p_user_id, p_concept_id, avg(ac.score)::numeric(5,2), count(*)::integer, now()
  from public.assessment_concepts ac
  where ac.user_id = p_user_id and ac.concept_id = p_concept_id
  having count(*) > 0
  on conflict (user_id, concept_id) do update
    set mastery_score = excluded.mastery_score,
        assessment_count = excluded.assessment_count,
        updated_at = excluded.updated_at;

  if not found then
    delete from public.concept_progress cp
    where cp.user_id = p_user_id and cp.concept_id = p_concept_id;
  end if;
end;
$$;

create or replace function public.on_assessment_concept_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    perform public.refresh_concept_progress(old.user_id, old.concept_id);
  end if;
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    perform public.refresh_concept_progress(new.user_id, new.concept_id);
  end if;
  return null;
end;
$$;

revoke all on function public.refresh_concept_progress(uuid, uuid) from public, anon, authenticated;
revoke all on function public.on_assessment_concept_change() from public, anon, authenticated;
create trigger assessment_concepts_refresh_progress
after insert or update or delete on public.assessment_concepts
for each row execute function public.on_assessment_concept_change();

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','subjects','chapters','concepts','documents','review_sessions',
    'messages','session_concepts','assessments','assessment_concepts',
    'concept_progress','pedagogical_memories','review_schedule','document_concepts'
  ] loop
    execute format('grant references, trigger on table public.%I to authenticated', t);
  end loop;
end $$;

revoke all on function public.rls_auto_enable() from public, anon, authenticated;

create policy coursematerials_select_own on storage.objects
for select to authenticated
using (bucket_id = 'coursematerials' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy coursematerials_insert_own on storage.objects
for insert to authenticated
with check (bucket_id = 'coursematerials' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy coursematerials_update_own on storage.objects
for update to authenticated
using (bucket_id = 'coursematerials' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'coursematerials' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy coursematerials_delete_own on storage.objects
for delete to authenticated
using (bucket_id = 'coursematerials' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
