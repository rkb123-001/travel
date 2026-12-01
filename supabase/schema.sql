-- Travel planner schema for Supabase (Postgres).
-- Run this whole file once in the Supabase SQL editor (Dashboard > SQL Editor > New query).
-- Re-running is safe: it drops and recreates the policies and helper function.


-- ---------------------------------------------------------------- tables

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  owner_email text not null default lower(coalesce(auth.jwt() ->> 'email', '')),  -- shown to collaborators
  title       text not null default 'New trip',
  subtitle    text not null default '',
  start_date  date not null,
  end_date    date not null,
  map_center  jsonb,                          -- {lat, lng, zoom}
  info        jsonb not null default '[]',    -- [{l: label, v: value}]
  banner_defs jsonb not null default '[]',    -- [{id, n: name, c: colour}]
  created_at  timestamptz not null default now(),
  constraint trips_dates_ok check (end_date >= start_date and end_date - start_date <= 120)
);

create table if not exists public.trip_members (
  trip_id    uuid not null references public.trips(id) on delete cascade,
  email      text not null,                   -- stored lower-case
  role       text not null check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (trip_id, email),
  constraint trip_members_email_lower check (email = lower(email))
);

create table if not exists public.days (
  trip_id uuid not null references public.trips(id) on delete cascade,
  idx     int  not null check (idx >= 0),
  title   text not null default '',
  note    text not null default '',
  banners jsonb not null default '[]',        -- [banner id]
  soc     jsonb not null default '[]',        -- ['family','friends']
  primary key (trip_id, idx)
);

create table if not exists public.places (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips(id) on delete cascade,
  name       text not null,
  cat        text not null default 'idea',
  src        text not null default 'yours',   -- 'yours' | 'idea'
  lat        double precision,
  lng        double precision,
  addr       text not null default '',
  note       text not null default '',
  links      jsonb not null default '[]',     -- [{label, url}]
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.stops (
  id        uuid primary key default gen_random_uuid(),
  trip_id   uuid not null references public.trips(id) on delete cascade,
  day_idx   int  not null check (day_idx >= 0),
  place_id  uuid references public.places(id) on delete cascade,  -- null = custom event
  title     text not null default '',         -- used by custom events
  time      text not null default '',         -- 'HH:MM'
  sort      int  not null default 0,
  done      boolean not null default false,
  soc       jsonb not null default '[]',
  note      text not null default ''
);

create table if not exists public.todos (
  id      uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  text    text not null,
  done    boolean not null default false,
  sort    int not null default 0
);

create index if not exists days_trip_idx    on public.days(trip_id);
create index if not exists places_trip_idx  on public.places(trip_id);
create index if not exists stops_trip_idx   on public.stops(trip_id);
create index if not exists todos_trip_idx   on public.todos(trip_id);
create index if not exists members_email_idx on public.trip_members(email);

-- ---------------------------------------------------------------- access helper
-- Returns 'owner', 'editor', 'viewer' or null for the signed-in user.
-- Runs as the function owner so it can read trips/trip_members without recursing through RLS.

create or replace function public.trip_role(t uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.trips where id = t and owner_id = auth.uid()) then 'owner'
    else (
      select m.role from public.trip_members m
      where m.trip_id = t
        and m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
      limit 1
    )
  end
$$;

revoke all on function public.trip_role(uuid) from public;
grant execute on function public.trip_role(uuid) to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.trips        enable row level security;
alter table public.trip_members enable row level security;
alter table public.days         enable row level security;
alter table public.places       enable row level security;
alter table public.stops        enable row level security;
alter table public.todos        enable row level security;

drop policy if exists trips_select on public.trips;
drop policy if exists trips_insert on public.trips;
drop policy if exists trips_update on public.trips;
drop policy if exists trips_delete on public.trips;

-- owner_id is checked directly so that INSERT ... RETURNING can see the brand-new row.
create policy trips_select on public.trips for select to authenticated
  using (owner_id = auth.uid() or public.trip_role(id) is not null);
create policy trips_insert on public.trips for insert to authenticated
  with check (owner_id = auth.uid());
create policy trips_update on public.trips for update to authenticated
  using (public.trip_role(id) in ('owner', 'editor'))
  with check (public.trip_role(id) in ('owner', 'editor'));
create policy trips_delete on public.trips for delete to authenticated
  using (owner_id = auth.uid());

-- Editors may change trip details but never the owner.
revoke update on public.trips from authenticated;
grant update (title, subtitle, start_date, end_date, map_center, info, banner_defs)
  on public.trips to authenticated;

drop policy if exists members_select on public.trip_members;
drop policy if exists members_insert on public.trip_members;
drop policy if exists members_update on public.trip_members;
drop policy if exists members_delete on public.trip_members;

create policy members_select on public.trip_members for select to authenticated
  using (public.trip_role(trip_id) is not null);
create policy members_insert on public.trip_members for insert to authenticated
  with check (public.trip_role(trip_id) = 'owner');
create policy members_update on public.trip_members for update to authenticated
  using (public.trip_role(trip_id) = 'owner')
  with check (public.trip_role(trip_id) = 'owner');
create policy members_delete on public.trip_members for delete to authenticated
  using (
    public.trip_role(trip_id) = 'owner'
    or email = lower(coalesce(auth.jwt() ->> 'email', ''))   -- members can leave a trip
  );

do $$
declare t text;
begin
  foreach t in array array['days', 'places', 'stops', 'todos'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);

    execute format('create policy %I on public.%I for select to authenticated using (public.trip_role(trip_id) is not null)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.trip_role(trip_id) in (''owner'', ''editor''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.trip_role(trip_id) in (''owner'', ''editor'')) with check (public.trip_role(trip_id) in (''owner'', ''editor''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.trip_role(trip_id) in (''owner'', ''editor''))', t || '_delete', t);
  end loop;
end $$;

-- Nobody who is signed out can touch anything.
revoke all on public.trips, public.trip_members, public.days, public.places, public.stops, public.todos from anon;
grant select, insert, update, delete on public.trips, public.trip_members, public.days,
  public.places, public.stops, public.todos to authenticated;
-- (the column-level update grant on trips above is re-applied here so it stays narrow)
revoke update on public.trips from authenticated;
grant update (title, subtitle, start_date, end_date, map_center, info, banner_defs)
  on public.trips to authenticated;

-- ---------------------------------------------------------------- realtime (live updates between collaborators)

do $$
declare t text;
begin
  foreach t in array array['trips', 'trip_members', 'days', 'places', 'stops', 'todos'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
