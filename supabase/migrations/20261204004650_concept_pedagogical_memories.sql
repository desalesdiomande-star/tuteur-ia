-- Mémoire pédagogique par concept : faits tirés des évaluations réelles (jamais de niveau inventé).
-- Étend la table existante (vide) sans toucher à ses politiques RLS propriétaire.
alter table public.pedagogical_memories
  add column if not exists concept_id uuid,
  add column if not exists recurring_errors jsonb not null default '[]'::jsonb,
  add column if not exists acquired_points jsonb not null default '[]'::jsonb,
  add column if not exists source_assessment_ids uuid[] not null default '{}'::uuid[],
  add column if not exists assessment_count integer not null default 0;

alter table public.pedagogical_memories
  add constraint pedagogical_memories_concept_id_user_id_fkey
    foreign key (concept_id, user_id) references public.concepts(id, user_id) on delete cascade,
  add constraint pedagogical_memories_recurring_errors_array_check
    check (jsonb_typeof(recurring_errors) = 'array'),
  add constraint pedagogical_memories_acquired_points_array_check
    check (jsonb_typeof(acquired_points) = 'array'),
  add constraint pedagogical_memories_concept_requires_two_assessments_check
    check (concept_id is null or (assessment_count >= 2 and cardinality(source_assessment_ids) >= 2));

alter table public.pedagogical_memories
  drop constraint pedagogical_memories_memory_type_check,
  add constraint pedagogical_memories_memory_type_check
    check (memory_type in ('preference', 'strength', 'difficulty', 'goal', 'note', 'concept'));

-- Une mémoire par concept et par utilisateur (les lignes sans concept restent libres : NULL distincts).
create unique index if not exists pedagogical_memories_user_concept_uidx
  on public.pedagogical_memories (user_id, concept_id);
create index if not exists pedagogical_memories_concept_user_idx
  on public.pedagogical_memories (concept_id, user_id);

alter table public.pedagogical_memories enable row level security;
grant select, insert, update, delete on table public.pedagogical_memories to authenticated;
revoke all on table public.pedagogical_memories from anon;

comment on column public.pedagogical_memories.recurring_errors is
  'Erreurs observées : [{ text, assessmentId, assessedAt }], tirées des évaluations sources.';
comment on column public.pedagogical_memories.acquired_points is
  'Points acquis observés : [{ text, assessmentId, assessedAt }].';
comment on column public.pedagogical_memories.source_assessment_ids is
  'Évaluations ayant servi au calcul ; la mémoire n''est recalculée que si cet ensemble change.';