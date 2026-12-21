-- Bookings + attached files. Run once in the Supabase SQL editor (Dashboard > SQL Editor > New query).
-- Safe to re-run.

-- ---------------------------------------------------------------- bookings table
create table if not exists public.bookings (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips(id) on delete cascade,
  type       text not null default 'other',   -- flight | stay | car | transport | activity | food | other
  title      text not null default '',
  provider   text not null default '',
  reference  text not null default '',
  start_date date,
  start_time text not null default '',        -- 'HH:MM'
  end_date   date,
  end_time   text not null default '',
  location   text not null default '',        -- name/address as written on the booking
  place_id   uuid references public.places(id) on delete set null,
  details    jsonb not null default '[]',     -- [{k: label, v: value}]
  files      jsonb not null default '[]',     -- [{path, name, size, type}]
  note       text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists bookings_trip_idx on public.bookings(trip_id);

-- calendar items created from a booking stay linked to it
alter table public.stops add column if not exists booking_id uuid references public.bookings(id) on delete cascade;
alter table public.stops add column if not exists booking_role text not null default '';   -- 'start' | 'end'

alter table public.bookings enable row level security;
drop policy if exists bookings_select on public.bookings;
drop policy if exists bookings_insert on public.bookings;
drop policy if exists bookings_update on public.bookings;
drop policy if exists bookings_delete on public.bookings;
create policy bookings_select on public.bookings for select to authenticated using (public.trip_role(trip_id) is not null);
create policy bookings_insert on public.bookings for insert to authenticated with check (public.trip_role(trip_id) in ('owner', 'editor'));
create policy bookings_update on public.bookings for update to authenticated using (public.trip_role(trip_id) in ('owner', 'editor')) with check (public.trip_role(trip_id) in ('owner', 'editor'));
create policy bookings_delete on public.bookings for delete to authenticated using (public.trip_role(trip_id) in ('owner', 'editor'));

revoke all on public.bookings from anon;
grant select, insert, update, delete on public.bookings to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.bookings;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- private file storage
-- Files live at  trip-files/<trip id>/<booking id>/<file name>  and are visible only to people on that trip.
insert into storage.buckets (id, name, public, file_size_limit)
values ('trip-files', 'trip-files', false, 20971520)   -- 20 MB per file
on conflict (id) do update set public = false, file_size_limit = 20971520;

create or replace function public.trip_role_for_path(p text)
returns text language plpgsql stable security definer set search_path = public as $$
declare t uuid;
begin
  begin t := (split_part(p, '/', 1))::uuid; exception when others then return null; end;
  return public.trip_role(t);
end $$;
revoke all on function public.trip_role_for_path(text) from public;
grant execute on function public.trip_role_for_path(text) to authenticated;

drop policy if exists trip_files_select on storage.objects;
drop policy if exists trip_files_insert on storage.objects;
drop policy if exists trip_files_update on storage.objects;
drop policy if exists trip_files_delete on storage.objects;
create policy trip_files_select on storage.objects for select to authenticated
  using (bucket_id = 'trip-files' and public.trip_role_for_path(name) is not null);
create policy trip_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files' and public.trip_role_for_path(name) in ('owner', 'editor'));
create policy trip_files_update on storage.objects for update to authenticated
  using (bucket_id = 'trip-files' and public.trip_role_for_path(name) in ('owner', 'editor'));
create policy trip_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files' and public.trip_role_for_path(name) in ('owner', 'editor'));
