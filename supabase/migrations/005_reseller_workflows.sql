-- 005_reseller_workflows.sql: Multi-channel labeled QRs, reseller saved instructions, and 3-stage customer PO delivery

create table if not exists payment_qr_channels (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles,
  slot integer not null default 1,
  label text not null,
  account_name text not null default '',
  account_number text not null default '',
  qr_path text not null default '',
  instructions text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists payment_qr_channels_owner on payment_qr_channels(owner_id, slot, created_at);
alter table payment_qr_channels enable row level security;

create table if not exists reseller_instructions (
  owner_id uuid not null references profiles,
  product_id uuid not null references products,
  instructions text not null default '',
  updated_at timestamptz not null default now(),
  primary key (owner_id, product_id)
);
alter table reseller_instructions enable row level security;

alter table purchase_orders drop constraint if exists purchase_orders_method_check;
alter table purchase_orders add constraint purchase_orders_method_check
  check (method in ('QR Ph', 'Manual GCash', 'Manual Bank', 'GCash', 'Maya', 'MariBank', 'Metrobank'));

create sequence if not exists customer_order_num start with 110001;
alter table customer_orders add column if not exists order_number bigint default nextval('customer_order_num');
update customer_orders set order_number = nextval('customer_order_num') where order_number is null;
alter table customer_orders add column if not exists vouch_url text not null default '';
alter table customer_orders add column if not exists qr_channel_id uuid references payment_qr_channels on delete set null;

alter table customer_orders drop constraint if exists customer_orders_status_check;
alter table customer_orders add constraint customer_orders_status_check
  check (status in ('Pending', 'Waiting for Payment', 'Paid', 'Delivering', 'Completed', 'Cancelled'));

alter table profiles add column if not exists vouch_url text not null default '';
