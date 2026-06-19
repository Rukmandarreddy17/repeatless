-- Enable pgvector extension
create extension if not exists vector;

-- Enable UUID generation
create extension if not exists "uuid-ossp";

-- PROFILES TABLE
create table if not exists public.profiles (
  id uuid primary key,
  email text not null,
  last_sync_time timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- GMAIL CREDENTIALS TABLE
create table if not exists public.gmail_credentials (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  access_token text not null,
  refresh_token text,
  token_expiry timestamp with time zone,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- THREADS TABLE
create table if not exists public.threads (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text,
  summary text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- EMAILS TABLE
create table if not exists public.emails (
  id text primary key,
  thread_id text not null references public.threads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text,
  from_address text,
  to_address text,
  date timestamp with time zone not null,
  body text,
  snippet text,
  label_ids text[],
  category text,
  summary text,
  message_id_header text,
  references_header text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- EMAIL EMBEDDINGS TABLE
create table if not exists public.email_embeddings (
  id uuid primary key default gen_random_uuid(),
  email_id text not null references public.emails(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  embedding vector(768) not null,
  metadata jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- CHAT MESSAGES TABLE
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  sources jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- INDEXES FOR PERFORMANCE
create index if not exists idx_emails_user_id on public.emails(user_id);
create index if not exists idx_emails_thread_id on public.emails(thread_id);
create index if not exists idx_emails_date on public.emails(date desc);
create index if not exists idx_emails_category on public.emails(category);

create index if not exists idx_threads_user_id on public.threads(user_id);
create index if not exists idx_threads_updated_at on public.threads(updated_at desc);

create index if not exists idx_embeddings_email_id on public.email_embeddings(email_id);
create index if not exists idx_embeddings_user_id on public.email_embeddings(user_id);

-- HNSW Vector Index for Cosine Distance Search
create index if not exists idx_embeddings_vector on public.email_embeddings using hnsw (embedding vector_cosine_ops);

-- MATCH EMAILS VECTOR SEARCH FUNCTION
create or replace function match_emails (
  query_embedding vector(768),
  match_threshold float,
  match_count int,
  filter_user_id uuid
)
returns table (
  id text,
  thread_id text,
  subject text,
  from_address text,
  to_address text,
  date timestamptz,
  body text,
  category text,
  summary text,
  similarity float
)
language plpgsql
as $$
begin
  return query
  select
    e.id,
    e.thread_id,
    e.subject,
    e.from_address,
    e.to_address,
    e.date,
    e.body,
    e.category,
    e.summary,
    1 - (e_emb.embedding <=> query_embedding) as similarity
  from email_embeddings e_emb
  join emails e on e_emb.email_id = e.id
  where e.user_id = filter_user_id
    and 1 - (e_emb.embedding <=> query_embedding) > match_threshold
  order by e_emb.embedding <=> query_embedding
  limit match_count;
end;
$$;

-- Disable Row Level Security (RLS) on all tables for public development access
alter table public.profiles disable row level security;
alter table public.gmail_credentials disable row level security;
alter table public.threads disable row level security;
alter table public.emails disable row level security;
alter table public.email_embeddings disable row level security;
alter table public.chat_messages disable row level security;
