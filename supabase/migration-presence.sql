-- Run once in the Supabase SQL editor if you already ran schema.sql before this update.
alter table public.trips add column if not exists owner_email text not null default lower(coalesce(auth.jwt() ->> 'email', ''));
update public.trips t set owner_email = lower(u.email) from auth.users u where u.id = t.owner_id and t.owner_email = '';
