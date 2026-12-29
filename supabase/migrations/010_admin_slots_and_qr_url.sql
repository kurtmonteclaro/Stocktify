-- 010_admin_slots_and_qr_url.sql: Fixed admin slots (1=jazlasaleta, 2=mirai), password hashes, and stored QR URLs
alter table profiles add column if not exists admin_slot integer;
alter table profiles add column if not exists password_hash text not null default '';
alter table profiles drop constraint if exists profiles_admin_slot_check;
alter table profiles add constraint profiles_admin_slot_check check (admin_slot is null or admin_slot in (1, 2));
create unique index if not exists profiles_admin_slot_unique on profiles(admin_slot) where admin_slot is not null;

alter table payment_qr_channels add column if not exists qr_url text not null default '';
