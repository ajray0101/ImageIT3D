-- ImageIT3D database schema for Supabase.
-- Run once in the Supabase dashboard: SQL Editor -> paste -> Run.
-- Accounts live in Supabase Auth (auth.users). Each project belongs to one account.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 80),
  spec jsonb not null,
  settings jsonb not null default '{}',
  listing jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists projects_owner_updated on public.projects (owner, updated_at desc);

-- Row Level Security: nobody can read or write rows except through a rule below.
-- The ImageIT3D server uses the secret key (which bypasses RLS) and ALSO filters every
-- query by the signed-in user. These rules are a second lock: even with the public
-- (publishable) key, a user can only ever touch their own projects.
alter table public.projects enable row level security;

drop policy if exists "Owners read their projects" on public.projects;
create policy "Owners read their projects" on public.projects
  for select to authenticated using ((select auth.uid()) = owner);

drop policy if exists "Owners add their projects" on public.projects;
create policy "Owners add their projects" on public.projects
  for insert to authenticated with check ((select auth.uid()) = owner);

drop policy if exists "Owners change their projects" on public.projects;
create policy "Owners change their projects" on public.projects
  for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);

drop policy if exists "Owners delete their projects" on public.projects;
create policy "Owners delete their projects" on public.projects
  for delete to authenticated using ((select auth.uid()) = owner);
