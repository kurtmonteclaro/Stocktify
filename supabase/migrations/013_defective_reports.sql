alter table reseller_inventory drop constraint if exists reseller_inventory_state_check;
alter table reseller_inventory add constraint reseller_inventory_state_check
  check (state in ('Available','Reserved','Sold','Defective'));

create table if not exists defective_reports (
  id uuid primary key default gen_random_uuid(),
  order_id text not null,
  order_kind text not null check (order_kind in ('Purchase','Customer')),
  purchase_order_id text references purchase_orders(id),
  reseller_id uuid not null references profiles(id),
  product_id uuid not null references products(id),
  product_name text not null,
  defective_item_id uuid references inventory_items(id),
  defective_code text not null default '',
  replacement_item_id uuid references inventory_items(id),
  replacement_code text not null default '',
  qty integer not null default 1 check (qty > 0),
  refund_due bigint not null default 0 check (refund_due >= 0),
  reseller_notes text not null default '',
  admin_notes text not null default '',
  status text not null default 'Pending' check (status in ('Pending','Replaced','Refunded')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists defective_reports_status_idx on defective_reports(status, created_at desc);
create index if not exists defective_reports_reseller_idx on defective_reports(reseller_id, created_at desc);
create index if not exists defective_reports_order_idx on defective_reports(order_id);

alter table defective_reports enable row level security;
