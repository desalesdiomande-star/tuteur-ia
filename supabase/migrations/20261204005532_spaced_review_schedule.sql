-- Répétition espacée : calcul en base, le client ne fait que lire review_schedule.
-- Une ligne par (utilisateur, concept), recalculée à chaque évaluation du concept
-- par un trigger distinct de celui de concept_progress (qui n'est pas modifié).

alter table public.review_schedule
  add column if not exists interval_days integer not null default 1,
  add column if not exists consecutive_successes integer not null default 0,
  add column if not exists recent_failures integer not null default 0,
  add column if not exists last_score numeric(5,2),
  add column if not exists last_assessed_at timestamptz;

alter table public.review_schedule
  add constraint review_schedule_interval_days_check check (interval_days between 1 and 365),
  add constraint review_schedule_consecutive_successes_check check (consecutive_successes >= 0),
  add constraint review_schedule_recent_failures_check check (recent_failures between 0 and 3),
  add constraint review_schedule_last_score_check check (last_score is null or last_score between 0 and 100);

create unique index if not exists review_schedule_user_concept_uidx
  on public.review_schedule (user_id, concept_id);

/*
  Paramètres du lab, réunis dans une seule fonction :
  - dernier score < 60 %                       → révision le lendemain (1 jour) ;
  - sinon, selon les réussites consécutives     → 1, 3, 7, 14 puis 30 jours ;
  - erreurs récurrentes (≥ 2 échecs sur les 3 dernières évaluations) → intervalle plafonné à 3 jours.
  Une « réussite » est un score ≥ 60 %.
*/
create or replace function public.compute_review_interval(
  p_last_score numeric,
  p_consecutive_successes integer,
  p_recent_failures integer
) returns integer
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when p_last_score < 60 then 1
    else least(
      case
        when p_consecutive_successes <= 1 then 1
        when p_consecutive_successes = 2 then 3
        when p_consecutive_successes = 3 then 7
        when p_consecutive_successes = 4 then 14
        else 30
      end,
      case when p_recent_failures >= 2 then 3 else 365 end
    )
  end;
$$;

comment on function public.compute_review_interval(numeric, integer, integer) is
  'Intervalle de révision en jours : < 60 % → 1 ; réussites consécutives 1,2,3,4,5+ → 1,3,7,14,30 ; ≥ 2 échecs sur les 3 dernières évaluations → 3 jours max.';

create or replace function public.refresh_review_schedule(p_user_id uuid, p_concept_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_last_score numeric;
  v_last_at timestamptz;
  v_successes integer := 0;
  v_recent_failures integer := 0;
  v_interval integer;
  v_score numeric;
  v_rank integer := 0;
begin
  for v_score, v_last_at in
    select ac.score, ac.created_at
    from public.assessment_concepts ac
    where ac.user_id = p_user_id and ac.concept_id = p_concept_id
    order by ac.created_at desc, ac.id desc
  loop
    v_rank := v_rank + 1;
    if v_rank = 1 then
      v_last_score := v_score;
    end if;
    if v_rank <= 3 and v_score < 60 then
      v_recent_failures := v_recent_failures + 1;
    end if;
    -- Réussites consécutives en partant de la plus récente.
    if v_successes = v_rank - 1 and v_score >= 60 then
      v_successes := v_successes + 1;
    end if;
    exit when v_rank >= 3 and v_successes < v_rank;
  end loop;

  if v_rank = 0 then
    delete from public.review_schedule rs where rs.user_id = p_user_id and rs.concept_id = p_concept_id;
    return;
  end if;

  select max(ac.created_at) into v_last_at
  from public.assessment_concepts ac
  where ac.user_id = p_user_id and ac.concept_id = p_concept_id;

  v_interval := public.compute_review_interval(v_last_score, v_successes, v_recent_failures);

  insert into public.review_schedule as rs (
    user_id, concept_id, due_at, status, interval_days, consecutive_successes,
    recent_failures, last_score, last_assessed_at, updated_at
  ) values (
    p_user_id, p_concept_id,
    -- Échéance au début du jour (heure d'Abidjan = UTC), pour « à réviser aujourd'hui ».
    (date_trunc('day', v_last_at at time zone 'UTC') + make_interval(days => v_interval)) at time zone 'UTC',
    'scheduled', v_interval, v_successes, v_recent_failures, v_last_score, v_last_at, now()
  )
  on conflict (user_id, concept_id) do update set
    due_at = excluded.due_at,
    status = 'scheduled',
    interval_days = excluded.interval_days,
    consecutive_successes = excluded.consecutive_successes,
    recent_failures = excluded.recent_failures,
    last_score = excluded.last_score,
    last_assessed_at = excluded.last_assessed_at,
    updated_at = excluded.updated_at;
end;
$$;

create or replace function public.on_assessment_concept_schedule_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    perform public.refresh_review_schedule(old.user_id, old.concept_id);
  end if;
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    perform public.refresh_review_schedule(new.user_id, new.concept_id);
  end if;
  return null;
end;
$$;

revoke all on function public.compute_review_interval(numeric, integer, integer) from public, anon, authenticated;
revoke all on function public.refresh_review_schedule(uuid, uuid) from public, anon, authenticated;
revoke all on function public.on_assessment_concept_schedule_change() from public, anon, authenticated;

create trigger assessment_concepts_refresh_schedule
after insert or update or delete on public.assessment_concepts
for each row execute function public.on_assessment_concept_schedule_change();

-- Le client lit son planning ; seules les fonctions ci-dessus l'écrivent.
alter table public.review_schedule enable row level security;
revoke insert, update, delete on table public.review_schedule from authenticated;
grant select on table public.review_schedule to authenticated;
revoke all on table public.review_schedule from anon;

-- Planning initial à partir des évaluations déjà enregistrées.
select public.refresh_review_schedule(pairs.user_id, pairs.concept_id)
from (select distinct user_id, concept_id from public.assessment_concepts) as pairs;