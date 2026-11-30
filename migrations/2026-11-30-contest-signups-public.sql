-- 2026-11-30 — contest entrants are visible to every member (owner's call).
-- Run once in Supabase → SQL Editor, AFTER 2026-11-30-contest-signups.sql. Safe to run again.
-- Members can still add or withdraw only their OWN sign-ups, and only before the deadline.

drop policy if exists signups_read on contest_signups;
create policy signups_read on contest_signups for select using (is_approved());
