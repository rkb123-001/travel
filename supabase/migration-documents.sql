-- Personal documents (passports, visas, insurance…). Private to each person: nobody else can see them, even on shared trips.
-- Run once in the Supabase SQL editor. Safe to re-run.

create table if not exists public.personal_docs (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null default 'other',  -- passport | visa | insurance | licence | health | ticket | other
  title      text not null default '',
  holder     text not null default '',
  number     text not null default '',
  country    text not null default '',
  issued     date,
  expires    date,
  valid_from date,
  notes      text not null default '',
  files      jsonb not null default '[]',      -- [{path, name, size, type}]
  created_at timestamptz not null default now()
);
create index if not exists personal_docs_owner_idx on public.personal_docs(owner_id);

alter table public.personal_docs enable row level security;
drop policy if exists personal_docs_own on public.personal_docs;
create policy personal_docs_own on public.personal_docs for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
revoke all on public.personal_docs from anon;
grant select, insert, update, delete on public.personal_docs to authenticated;

-- private file storage: personal-files/<your user id>/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('personal-files', 'personal-files', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

drop policy if exists personal_files_select on storage.objects;
drop policy if exists personal_files_insert on storage.objects;
drop policy if exists personal_files_update on storage.objects;
drop policy if exists personal_files_delete on storage.objects;
create policy personal_files_select on storage.objects for select to authenticated
  using (bucket_id = 'personal-files' and split_part(name, '/', 1) = auth.uid()::text);
create policy personal_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'personal-files' and split_part(name, '/', 1) = auth.uid()::text);
create policy personal_files_update on storage.objects for update to authenticated
  using (bucket_id = 'personal-files' and split_part(name, '/', 1) = auth.uid()::text);
create policy personal_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'personal-files' and split_part(name, '/', 1) = auth.uid()::text);
