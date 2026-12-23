-- 2026-12-23 — let OFFICERS save the mentor list. Supabase → SQL Editor.
-- Safe to run again. Full admins do not need this: the mentor list already
-- works for them. Run it only AFTER 2026-11-24-officer-level.sql; it is the
-- same rule with one more field, 'mentors', on the list officers may change.

create or replace function guard_settings_update() returns trigger
language plpgsql security definer set search_path = public as
$$
declare bad text;
begin
  if auth.uid() is null or is_full_admin() then return new; end if;
  select k into bad from (
    select jsonb_object_keys(coalesce(new.data,'{}')) k
    union select jsonb_object_keys(coalesce(old.data,'{}'))
  ) ks
  where (new.data -> k) is distinct from (old.data -> k)
    and k not in ('cakeDone','gameWinners','agendaHeader','urduNames',
                  'agendaChecklist','agendaAssets','agendaTemplate','mentors')
  limit 1;
  if bad is not null then
    raise exception 'only the full admin can change club settings (%)', bad;
  end if;
  return new;
end $$;
