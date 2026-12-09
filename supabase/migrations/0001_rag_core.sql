create extension if not exists vector;

create table documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  file_path text,                       -- path/URL of the source PDF
  created_at timestamptz default now()
);

create table document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  chunk_index int not null,
  page int,
  content text not null,
  embedding vector(1536) not null       -- must match EMBEDDING_MODEL dimensions
);
create index on document_chunks using hnsw (embedding vector_cosine_ops);

create table chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  created_at timestamptz default now()
);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references chat_sessions(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  citations jsonb,
  created_at timestamptz default now()
);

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
  where 1 - (c.embedding <=> query_embedding) >= min_similarity
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- The server uses the service role (bypasses RLS). Enable RLS so clients can't read directly.
alter table documents enable row level security;
alter table document_chunks enable row level security;
alter table chat_sessions enable row level security;
alter table chat_messages enable row level security;
create policy "own sessions" on chat_sessions for all using (user_id = auth.uid());
create policy "own messages" on chat_messages for all using (
  session_id in (select id from chat_sessions where user_id = auth.uid())
);
