-- Document lifecycle (admin dashboard) ---------------------------------------
alter table documents
  add column if not exists status text not null default 'ready'
    check (status in ('processing', 'ready', 'failed')),
  add column if not exists error text,
  add column if not exists page_count int,
  add column if not exists chunk_count int,
  add column if not exists updated_at timestamptz default now();

-- Chat history ordering -------------------------------------------------------
alter table chat_sessions add column if not exists updated_at timestamptz default now();
create index if not exists chat_sessions_user_updated_idx on chat_sessions (user_id, updated_at desc);
create index if not exists chat_messages_session_created_idx on chat_messages (session_id, created_at);

-- Private bucket for the source PDFs (served to the app via short-lived signed URLs)
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

-- Don't retrieve from documents whose indexing failed (they may hold partial chunks).
create or replace function match_document_chunks(
  query_embedding vector(1536),
  match_count int default 6,
  min_similarity float default 0.3
)
returns table (
  id uuid, document_id uuid, title text, page int,
  content text, similarity float
)
language sql stable as $$
  select c.id, c.document_id, d.title, c.page, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from document_chunks c
  join documents d on d.id = c.document_id
  where d.status <> 'failed'
    and 1 - (c.embedding <=> query_embedding) >= min_similarity
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- To make someone an admin (role is read from app_metadata, which clients cannot edit):
--   update auth.users
--   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
--   where email = 'you@university.edu';
