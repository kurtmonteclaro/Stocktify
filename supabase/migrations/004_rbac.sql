-- 004_rbac.sql: Strict 3-role RBAC (ADMIN, RESELLER, CUSTOMER) & single-admin enforcement
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('ADMIN', 'RESELLER', 'CUSTOMER'));
create unique index if not exists one_admin on profiles(role) where role = 'ADMIN';

alter table profiles add column if not exists store_name text not null default '';
alter table profiles add column if not exists payment_qr_url text not null default '';

alter table customer_orders add column if not exists customer_id uuid references profiles;
create index if not exists customer_orders_buyer on customer_orders(customer_id, created_at desc);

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
        insert into public.profiles(id, name, email, role, store_name, payment_qr_url)
        values(
          new.id,
          left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), 100),
          new.email,
          safe_role,
          safe_store,
          safe_qr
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
