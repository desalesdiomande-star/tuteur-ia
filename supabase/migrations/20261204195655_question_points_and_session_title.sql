-- Notation en points : barème et points obtenus de chaque question, cohérents en base.
-- Colonnes nullables : les évaluations existantes (antérieures) gardent leur calcul en pourcentage.
alter table public.assessments
  add column if not exists max_points numeric(6,2),
  add column if not exists earned_points numeric(6,2);

alter table public.assessments
  add constraint assessments_max_points_check check (max_points is null or (max_points > 0 and max_points <= 20)),
  add constraint assessments_earned_points_check check (
    earned_points is null or (max_points is not null and earned_points >= 0 and earned_points <= max_points)
  );

comment on column public.assessments.max_points is
  'Barème de la question (points). Pour un examen, la somme des barèmes vaut 20.';
comment on column public.assessments.earned_points is
  'Points obtenus après correction (0 ≤ points ≤ barème). Null tant que la question n''est pas corrigée.';

-- Titre facultatif d'une séance (seul champ modifiable d'une séance).
alter table public.review_sessions
  add column if not exists title text;
alter table public.review_sessions
  add constraint review_sessions_title_length_check check (title is null or char_length(title) between 1 and 120);

grant select, insert, update, delete on table public.assessments to authenticated;
grant select, insert, update, delete on table public.review_sessions to authenticated;
revoke all on table public.assessments from anon;
revoke all on table public.review_sessions from anon;