-- 2026-12-24 — private speaking path. Run once in Supabase → SQL Editor.
-- Safe to run again. Until it runs, the feature stays hidden in the app.
--
-- A full admin starts a path for a member and becomes the helper (coach_id).
-- ONLY those two people can read it in the app. Other admins and officers cannot.

create table if not exists speaking_paths (
  profile_id uuid primary key references profiles(id) on delete cascade,
  coach_id   uuid not null references profiles(id) on delete cascade,
  started    date not null default current_date,
  check (profile_id <> coach_id)
);

-- one row per thing done; the key makes a double tap harmless
create table if not exists speaking_path_log (
  profile_id uuid not null references speaking_paths(profile_id) on delete cascade,
  ref        text not null check (ref ~ '^((day|vid):[0-9]{4}-[0-9]{2}-[0-9]{2}|club|rec[123]|call|ice)$'),
  created_at timestamptz not null default now(),
  primary key (profile_id, ref)
);

create or replace function on_speaking_path(p_id uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from speaking_paths p
                 where p.profile_id = p_id
                   and my_profile_id() in (p.profile_id, p.coach_id)) $$;

alter table speaking_paths    enable row level security;
alter table speaking_path_log enable row level security;

drop policy if exists speaking_paths_read  on speaking_paths;
drop policy if exists speaking_paths_start on speaking_paths;
drop policy if exists speaking_paths_end   on speaking_paths;
create policy speaking_paths_read on speaking_paths for select
  using (my_profile_id() in (profile_id, coach_id));
create policy speaking_paths_start on speaking_paths for insert
  with check (is_full_admin() and coach_id = my_profile_id());
create policy speaking_paths_end on speaking_paths for delete
  using (coach_id = my_profile_id());

drop policy if exists speaking_path_log_read   on speaking_path_log;
drop policy if exists speaking_path_log_add    on speaking_path_log;
drop policy if exists speaking_path_log_remove on speaking_path_log;
create policy speaking_path_log_read   on speaking_path_log for select using (on_speaking_path(profile_id));
create policy speaking_path_log_add    on speaking_path_log for insert with check (on_speaking_path(profile_id));
create policy speaking_path_log_remove on speaking_path_log for delete using (on_speaking_path(profile_id));
