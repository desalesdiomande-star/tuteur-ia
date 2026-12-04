begin;
alter table public.documents
  add column file_size_bytes bigint,
  add column error_message text,
  add constraint documents_file_size_bytes_check
    check (file_size_bytes is null or file_size_bytes between 1 and 20971520);

alter table public.subjects
  add column anythingllm_workspace_slug text;

alter table public.documents enable row level security;
alter table public.subjects enable row level security;
grant select, insert, update, delete on table public.documents to authenticated;
grant select, insert, update, delete on table public.subjects to authenticated;
commit;