
begin;
revoke references, trigger on table
  public.profiles, public.subjects, public.chapters, public.concepts, public.documents,
  public.review_sessions, public.messages, public.session_concepts, public.assessments,
  public.assessment_concepts, public.concept_progress, public.pedagogical_memories,
  public.review_schedule, public.document_concepts
from authenticated;

create index messages_session_user_fk_idx on public.messages(session_id, user_id);
create index session_concepts_session_user_fk_idx on public.session_concepts(session_id, user_id);
create index session_concepts_concept_user_fk_idx on public.session_concepts(concept_id, user_id);
create index assessments_session_user_fk_idx on public.assessments(session_id, user_id);
create index assessment_concepts_assessment_user_fk_idx on public.assessment_concepts(assessment_id, user_id);
create index assessment_concepts_concept_user_fk_idx on public.assessment_concepts(concept_id, user_id);
create index concept_progress_concept_user_fk_idx on public.concept_progress(concept_id, user_id);
create index document_concepts_document_user_fk_idx on public.document_concepts(document_id, user_id);
create index document_concepts_concept_user_fk_idx on public.document_concepts(concept_id, user_id);

create index profiles_user_id_fk_idx on public.profiles(user_id);
create index subjects_user_id_fk_idx on public.subjects(user_id);
create index chapters_user_id_fk_idx on public.chapters(user_id);
create index concepts_user_id_fk_idx on public.concepts(user_id);
create index documents_user_id_fk_idx on public.documents(user_id);
create index review_sessions_user_id_fk_idx on public.review_sessions(user_id);
create index messages_user_id_fk_idx on public.messages(user_id);
create index session_concepts_user_id_fk_idx on public.session_concepts(user_id);
create index assessments_user_id_fk_idx on public.assessments(user_id);
create index assessment_concepts_user_id_fk_idx on public.assessment_concepts(user_id);
create index concept_progress_user_id_fk_idx on public.concept_progress(user_id);
create index pedagogical_memories_user_id_fk_idx on public.pedagogical_memories(user_id);
create index review_schedule_user_id_fk_idx on public.review_schedule(user_id);
create index document_concepts_user_id_fk_idx on public.document_concepts(user_id);
commit;
