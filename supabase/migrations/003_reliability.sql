alter table customer_orders add column request_id uuid;
create unique index customer_order_retry on customer_orders(owner_id,request_id) where request_id is not null;
alter table purchase_orders add column recipient jsonb;
alter table google_sheet_connections add column next_sync_at timestamptz not null default now();
create index sheet_schedule on google_sheet_connections(next_sync_at);
create table payment_refunds (
 id text primary key,
 provider_id text not null,
 amount bigint not null check(amount>0),
 currency text not null check(currency='PHP'),
 created_at timestamptz not null default now()
);
create index refund_payment on payment_refunds(provider_id);
alter table payment_refunds enable row level security;

