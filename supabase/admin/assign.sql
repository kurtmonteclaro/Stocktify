-- Run with psql -v admin_uuid=YOUR_VERIFIED_AUTH_UUID -f supabase/admin/assign.sql.
-- Retain the applied UUID-bearing migration in your private deployment records.
begin;
select set_config('stockpulse.admin_uuid', :'admin_uuid', true);
do $$ begin
 update public.profiles set role='ADMIN' where id=current_setting('stockpulse.admin_uuid')::uuid;
 if not found then raise exception 'Trusted account does not exist'; end if;
end $$;
insert into public.audit_logs(actor,action,detail) values(current_setting('stockpulse.admin_uuid')::uuid,'admin.assign','Trusted deployment migration');
commit;
