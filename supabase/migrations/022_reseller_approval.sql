-- 022_reseller_approval.sql: New resellers wait for Admin approval; last_seen_at drives the Admin-only online status
alter table profiles add column if not exists last_seen_at timestamptz;
-- Everyone who already has an account stays approved. New resellers are set to pending by the sign-up trigger and by setAccountRole().
alter table profiles add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'declined'));

do $$
begin
  if exists (select 1 from pg_proc where proname = 'on_signup' and pronamespace = 'public'::regnamespace) then
    execute $fn$
      create or replace function public.on_signup() returns trigger language plpgsql security definer set search_path='' as $body$
      declare
        requested_role text := upper(coalesce(nullif(trim(new.raw_user_meta_data->>'role'), ''), 'RESELLER'));
        safe_role text := case when requested_role in ('RESELLER', 'CUSTOMER') then requested_role else 'CUSTOMER' end;
        safe_store text := case when safe_role = 'RESELLER' then left(coalesce(trim(new.raw_user_meta_data->>'store_name'), ''), 120) else '' end;
        safe_qr text := case when safe_role = 'RESELLER' then left(coalesce(trim(new.raw_user_meta_data->>'payment_qr_url'), ''), 500) else '' end;
      begin
        insert into public.profiles(id, name, email, role, store_name, payment_qr_url, approval)
        values(
          new.id,
          left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), 100),
          new.email,
          safe_role,
          safe_store,
          safe_qr,
          case when safe_role = 'RESELLER' then 'pending' else 'approved' end
        );
        if safe_role = 'RESELLER' then
          insert into public.notifications(owner_id, title, body)
          select id, 'New reseller registration', new.email from public.profiles where role = 'ADMIN';
        end if;
        return new;
      end;
      $body$;
    $fn$;
  end if;
end $$;
