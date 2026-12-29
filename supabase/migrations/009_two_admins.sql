-- 009_two_admins.sql: Enforce at most 2 fixed ADMIN accounts and track first-time OAuth role onboarding
drop index if exists one_admin;

alter table profiles add column if not exists role_confirmed boolean not null default true;

create or replace function public.enforce_max_two_admins() returns trigger language plpgsql as $$
declare
  admin_count integer;
begin
  if new.role = 'ADMIN' then
    select count(*) into admin_count
    from public.profiles
    where role = 'ADMIN' and id <> new.id;
    if admin_count >= 2 then
      raise exception 'Maximum of two ADMIN accounts allowed.' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists stockpulse_max_two_admins on profiles;
create trigger stockpulse_max_two_admins
  before insert or update of role on profiles
  for each row execute function public.enforce_max_two_admins();
