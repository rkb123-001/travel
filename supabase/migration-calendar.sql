-- Live calendar link + reminders. Run once in the Supabase SQL editor AFTER migration-bookings.sql. Safe to re-run.

-- reminders on each booking: null = the defaults for its type, [] = none, or [{at: 'start'|'end', min: minutes before}]
alter table public.bookings add column if not exists reminders jsonb;

-- secret link for the calendar feed (anyone with the link can read the trip's calendar, nothing else)
alter table public.trips add column if not exists feed_token text unique;

-- create (or, with reset = true, replace) the link. Owners and editors only.
create or replace function public.set_calendar_feed(t uuid, reset boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  if public.trip_role(t) is null or public.trip_role(t) not in ('owner', 'editor') then raise exception 'Only the owner or an editor can do this'; end if;
  update public.trips
     set feed_token = case when reset or feed_token is null then replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') else feed_token end
   where id = t
  returning feed_token into tok;
  return tok;
end $$;
revoke all on function public.set_calendar_feed(uuid, boolean) from public;
grant execute on function public.set_calendar_feed(uuid, boolean) to authenticated;

-- turn the link off
create or replace function public.clear_calendar_feed(t uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.trip_role(t) is null or public.trip_role(t) not in ('owner', 'editor') then raise exception 'Only the owner or an editor can do this'; end if;
  update public.trips set feed_token = null where id = t;
end $$;
revoke all on function public.clear_calendar_feed(uuid) from public;
grant execute on function public.clear_calendar_feed(uuid) to authenticated;

-- what the calendar app reads: only calendar-relevant fields, only for a valid link
create or replace function public.calendar_feed(tok text)
returns json language sql stable security definer set search_path = public as $$
  with t as (select id, title, start_date, end_date from public.trips where feed_token = tok and length(tok) >= 40)
  select case when not exists (select 1 from t) then null else json_build_object(
    'trip', (select row_to_json(t) from t),
    'bookings', coalesce((select json_agg(json_build_object(
        'id', b.id, 'type', b.type, 'title', b.title, 'provider', b.provider, 'reference', b.reference,
        'start_date', b.start_date, 'start_time', b.start_time, 'end_date', b.end_date, 'end_time', b.end_time,
        'location', b.location, 'place_id', b.place_id, 'details', b.details, 'reminders', b.reminders))
      from public.bookings b where b.trip_id = (select id from t)), '[]'::json),
    'stops', coalesce((select json_agg(json_build_object('id', s.id, 'day_idx', s.day_idx, 'place_id', s.place_id, 'title', s.title, 'time', s.time, 'note', s.note, 'booking_id', s.booking_id))
      from public.stops s where s.trip_id = (select id from t)), '[]'::json),
    'places', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'addr', p.addr, 'note', p.note))
      from public.places p where p.trip_id = (select id from t)), '[]'::json)
  ) end
$$;
revoke all on function public.calendar_feed(text) from public;
grant execute on function public.calendar_feed(text) to anon, authenticated;
