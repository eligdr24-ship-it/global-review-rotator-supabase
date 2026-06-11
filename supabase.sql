-- Run this in Supabase SQL Editor

create table if not exists active_uploads (
  id bigserial primary key,
  file_name text not null,
  uploaded_at timestamptz not null default now(),
  links jsonb not null,
  texts jsonb not null,
  active boolean not null default true
);

create index if not exists active_uploads_active_uploaded_idx
on active_uploads (active, uploaded_at desc);

create table if not exists progress_items (
  id bigserial primary key,
  user_name text not null,
  link text,
  text text,
  done_at timestamptz not null default now()
);

create index if not exists progress_items_user_done_idx
on progress_items (user_name, done_at desc);
