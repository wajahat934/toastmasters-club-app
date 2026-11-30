-- 2026-11-30 — contest sign-ups. Run once in Supabase → SQL Editor.
-- Safe to run again.
--
-- On a contest meeting (set up by the VPE on the meeting card) members do not
-- book roles; they sign up for the contests they want to enter. One row per
-- member per contest. Every member can see the entrants; a member changes only their own rows, and only
-- before the meeting's deadline (meetings.config.contest.deadline). Officers
-- see and change all of them, any time.

create table if not exists contest_signups (
  meeting_id uuid not null references meetings(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  contest text not null,
  created_at timestamptz not null default now(),
  primary key (meeting_id, profile_id, contest)
);
alter table contest_signups enable row level security;

create or replace function contest_open(m_id uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from meetings m
                 where m.id = m_id
                   and (m.config->'contest'->>'deadline') is not null
                   and (m.config->'contest'->>'deadline')::timestamptz > now()) $$;

drop policy if exists signups_read   on contest_signups;
drop policy if exists signups_add    on contest_signups;
drop policy if exists signups_remove on contest_signups;

-- (updated 2026-11-30: every approved member can see the entrants)
create policy signups_read on contest_signups for select
  using (is_approved());
create policy signups_add on contest_signups for insert
  with check ((profile_id = my_profile_id() and is_approved() and contest_open(meeting_id)) or is_admin());
create policy signups_remove on contest_signups for delete
  using ((profile_id = my_profile_id() and contest_open(meeting_id)) or is_admin());
