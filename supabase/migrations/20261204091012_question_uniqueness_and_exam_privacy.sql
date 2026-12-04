-- Cohérence des questions : mémoire de séance (énoncé normalisé + empreinte), concepts visés,
-- passages utilisés (diversification) et correction d'examen en attente, chiffrée côté serveur.
-- Les politiques RLS propriétaire existantes de public.assessments s'appliquent à ces colonnes.
alter table public.assessments
  add column if not exists question_normalized text,
  add column if not exists question_hash text,
  add column if not exists concept_ids uuid[] not null default '{}'::uuid[],
  add column if not exists source_keys text[] not null default '{}'::text[],
  add column if not exists pending_result text;

alter table public.assessments
  add constraint assessments_question_hash_format_check
    check (question_hash is null or question_hash ~ '^[0-9a-f]{64}$'),
  add constraint assessments_session_question_hash_key unique (session_id, question_hash);

-- Recherche des questions récentes d'un même concept (7 derniers jours).
create index if not exists assessments_user_created_idx on public.assessments (user_id, created_at desc);
create index if not exists assessments_concept_ids_gin_idx on public.assessments using gin (concept_ids);

grant select, insert, update, delete on table public.assessments to authenticated;
revoke all on table public.assessments from anon;

comment on column public.assessments.question_normalized is
  'Énoncé normalisé (minuscules, sans accents ni ponctuation, espaces réduits) pour la détection de doublons.';
comment on column public.assessments.question_hash is
  'SHA-256 hexadécimal de question_normalized ; unique par séance.';
comment on column public.assessments.source_keys is
  'Clés des passages utilisés pour générer la question ; exclus des questions suivantes de la séance.';
comment on column public.assessments.pending_result is
  'Correction d''examen chiffrée, conservée tant que la copie n''est pas entièrement corrigée ; jamais lisible en clair.';