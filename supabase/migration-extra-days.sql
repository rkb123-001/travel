-- Days shown before and after the trip (for prep and what comes straight after). Run once in the Supabase SQL editor. Safe to re-run.
alter table public.trips add column if not exists pre_days int not null default 7;
alter table public.trips add column if not exists post_days int not null default 7;
alter table public.trips drop constraint if exists trips_extra_days_ok;
alter table public.trips add constraint trips_extra_days_ok check (pre_days between 0 and 60 and post_days between 0 and 60);

-- plans on those days use day numbers below 0 (before) or past the last trip day (after)
alter table public.stops drop constraint if exists stops_day_idx_check;
alter table public.days drop constraint if exists days_idx_check;

-- editors may change the new settings
revoke update on public.trips from authenticated;
grant update (title, subtitle, start_date, end_date, map_center, info, banner_defs, pre_days, post_days) on public.trips to authenticated;
