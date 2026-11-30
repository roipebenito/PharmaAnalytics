-- Run this once in the Supabase SQL Editor.
-- It creates the table and grants the server's service_role key access.
-- RLS stays enabled; service_role bypasses RLS, but it still needs table grants.

create table if not exists public.workspaces (
  name text primary key,
  state jsonb,
  session jsonb,
  state_updated_at text,
  session_updated_at text
);

grant usage on schema public to service_role;
grant select, insert, update, delete on public.workspaces to service_role;

alter table public.workspaces enable row level security;

-- Optional: inspect the table from the SQL Editor.
-- select name, state_updated_at, session_updated_at from public.workspaces order by name;
