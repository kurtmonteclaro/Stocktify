alter table profiles add constraint profile_auth foreign key(id) references auth.users(id);
create function public.on_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,name,email) values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),split_part(new.email,'@',1)),100),new.email);
 insert into public.notifications(owner_id,title,body) select id,'New reseller registration',new.email from public.profiles where role='ADMIN';
 return new;
end $$;
revoke all on function public.on_signup() from public,anon,authenticated;
create trigger stockpulse_signup after insert on auth.users for each row execute function public.on_signup();
insert into profiles(id,name,email) select id,coalesce(raw_user_meta_data->>'name',split_part(email,'@',1)),email from auth.users on conflict do nothing;
-- All business writes go through authenticated server operations. Costs, codes and tokens have no client policies.
revoke all on profiles,games,categories,subtypes,products,inventory_items,stock_reservations,reseller_inventory,reseller_pricing,purchase_orders,purchase_order_items,customer_orders,customer_order_items,payments,payment_settings,payment_webhook_events,transactions,notifications,google_sheet_connections,audit_logs,rate_limits from anon,authenticated;
revoke all on sequence order_sequence,audit_logs_id_seq from anon,authenticated;
create policy own_profile on profiles for select to authenticated using (id=(select auth.uid()));
create policy own_notifications on notifications for select to authenticated using (owner_id=(select auth.uid()));
create policy own_purchases on purchase_orders for select to authenticated using (owner_id=(select auth.uid()));
create policy own_customer_orders on customer_orders for select to authenticated using (owner_id=(select auth.uid()));
grant select on profiles,notifications,purchase_orders,customer_orders to authenticated;
alter publication supabase_realtime add table notifications;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('stockpulse-private','stockpulse-private',false,5242880,array['image/png','image/jpeg','image/webp']) on conflict do nothing;
