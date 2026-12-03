-- Concepts are scoped to a subject through a chapter or at least one document.
-- Keep chapter optional because document-linked concepts need no chapter.
alter table public.concepts alter column chapter_id drop not null;

create or replace function public.save_concept_with_documents(
  p_subject_id uuid,
  p_concept_id uuid,
  p_title text,
  p_description text,
  p_chapter_id uuid,
  p_document_ids uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid := auth.uid();
  v_document_ids uuid[];
  v_document_count integer;
  v_concept public.concepts%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'CONCEPT_AUTH_REQUIRED';
  end if;
  if p_title is null or length(btrim(p_title)) < 1 or length(btrim(p_title)) > 160 then
    raise exception using errcode = '22023', message = 'CONCEPT_TITLE_INVALID';
  end if;
  if p_description is not null and length(btrim(p_description)) > 1000 then
    raise exception using errcode = '22023', message = 'CONCEPT_DESCRIPTION_INVALID';
  end if;
  if not exists (
    select 1 from public.subjects s where s.id = p_subject_id and s.user_id = v_user_id
  ) then
    raise exception using errcode = 'P0002', message = 'CONCEPT_SUBJECT_NOT_FOUND';
  end if;

  select coalesce(array_agg(distinct doc_id), '{}'::uuid[])
    into v_document_ids
    from unnest(coalesce(p_document_ids, '{}'::uuid[])) as requested(doc_id);

  if p_chapter_id is not null and not exists (
    select 1 from public.chapters c
    where c.id = p_chapter_id and c.user_id = v_user_id and c.subject_id = p_subject_id
  ) then
    raise exception using errcode = 'P0002', message = 'CONCEPT_CHAPTER_NOT_FOUND';
  end if;

  if cardinality(v_document_ids) > 0 then
    select count(*) into v_document_count
    from public.documents d
    where d.id = any(v_document_ids)
      and d.user_id = v_user_id
      and d.subject_id = p_subject_id
      and d.status = 'ready';
    if v_document_count <> cardinality(v_document_ids) then
      raise exception using errcode = 'P0002', message = 'CONCEPT_DOCUMENT_NOT_FOUND';
    end if;
  end if;
  if p_chapter_id is null and cardinality(v_document_ids) = 0 then
    raise exception using errcode = '23514', message = 'CONCEPT_REQUIRES_CHAPTER_OR_DOCUMENT';
  end if;

  -- Serialize the duplicate check for this owner to avoid concurrent duplicate names.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 7741));
  if exists (
    select 1
    from public.concepts c
    where c.user_id = v_user_id
      and c.id is distinct from p_concept_id
      and lower(btrim(c.title)) = lower(btrim(p_title))
      and (
        exists (
          select 1 from public.chapters ch
          where ch.id = c.chapter_id and ch.user_id = v_user_id and ch.subject_id = p_subject_id
        )
        or exists (
          select 1
          from public.document_concepts dc
          join public.documents d on d.id = dc.document_id and d.user_id = dc.user_id
          where dc.concept_id = c.id and dc.user_id = v_user_id and d.subject_id = p_subject_id
        )
      )
  ) then
    raise exception using errcode = '23505', message = 'CONCEPT_DUPLICATE';
  end if;

  if p_concept_id is null then
    insert into public.concepts (user_id, chapter_id, title, description)
    values (v_user_id, p_chapter_id, btrim(p_title), nullif(btrim(p_description), ''))
    returning * into v_concept;
  else
    update public.concepts c
    set chapter_id = p_chapter_id,
        title = btrim(p_title),
        description = nullif(btrim(p_description), '')
    where c.id = p_concept_id
      and c.user_id = v_user_id
      and (
        exists (
          select 1 from public.chapters ch
          where ch.id = c.chapter_id and ch.user_id = v_user_id and ch.subject_id = p_subject_id
        )
        or exists (
          select 1
          from public.document_concepts dc
          join public.documents d on d.id = dc.document_id and d.user_id = dc.user_id
          where dc.concept_id = c.id and dc.user_id = v_user_id and d.subject_id = p_subject_id
        )
      )
    returning c.* into v_concept;
    if not found then
      raise exception using errcode = 'P0002', message = 'CONCEPT_NOT_FOUND';
    end if;
    delete from public.document_concepts dc
    where dc.concept_id = v_concept.id and dc.user_id = v_user_id;
  end if;

  insert into public.document_concepts (user_id, document_id, concept_id)
  select v_user_id, requested.doc_id, v_concept.id
  from unnest(v_document_ids) as requested(doc_id);

  return jsonb_build_object(
    'id', v_concept.id,
    'title', v_concept.title,
    'description', v_concept.description,
    'chapter_id', v_concept.chapter_id,
    'document_ids', to_jsonb(v_document_ids)
  );
end;
$function$;

revoke all on function public.save_concept_with_documents(uuid, uuid, text, text, uuid, uuid[]) from public;
revoke all on function public.save_concept_with_documents(uuid, uuid, text, text, uuid, uuid[]) from anon;
grant execute on function public.save_concept_with_documents(uuid, uuid, text, text, uuid, uuid[]) to authenticated;
grant select, insert, update, delete on public.concepts, public.document_concepts to authenticated;
