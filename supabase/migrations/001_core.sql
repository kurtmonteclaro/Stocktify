create table profiles (
 id uuid primary key, name text not null, email text not null, role text not null default 'RESELLER' check(role in ('ADMIN','RESELLER')),
 suspended boolean not null default false, created_at timestamptz not null default now()
);
create unique index one_admin on profiles(role) where role='ADMIN';
create table games (id uuid primary key default gen_random_uuid(), name text not null unique);
create table categories (id uuid primary key default gen_random_uuid(), name text not null unique);
create table subtypes (id uuid primary key default gen_random_uuid(), name text not null unique);
create table products (
 id uuid primary key default gen_random_uuid(),name text not null,game_id uuid references games,category_id uuid references categories,
 subtype_id uuid references subtypes,description text not null default '',cost integer not null check(cost>=0),price integer not null check(price>=100),
 threshold integer not null default 10 check(threshold>=0), archived boolean not null default false,created_at timestamptz not null default now()
);
create table reseller_pricing (product_id uuid references products,owner_id uuid references profiles,price integer not null check(price>=100),primary key(product_id,owner_id));
create sequence order_sequence;
create function new_order_id() returns text language sql volatile as $$
 select 'SP-'||to_char(now() at time zone 'Asia/Manila','YYYYMMDD')||'-'||case when length(n)<4 then lpad(n,4,'0') else n end from (select nextval('order_sequence')::text n) v
$$;
create table purchase_orders (
 id text primary key default new_order_id(),owner_id uuid not null references profiles, request_id uuid not null, unique(owner_id,request_id),
 method text not null check(method in ('QR Ph','Manual GCash','Manual Bank')),
 status text not null default 'Pending' check(status in ('Pending','Awaiting Payment','Pending Verification','Completed','Expired','Failed','Cancelled','Refunded','Payment Review')),
 total bigint not null check(total>=0),currency text not null default 'PHP' check(currency='PHP'),
 expires_at timestamptz not null default now()+interval '30 minutes',created_at timestamptz not null default now()
);
create table purchase_order_items (order_id text primary key references purchase_orders,product_id uuid not null references products,product_name text not null,qty integer not null check(qty>0),price integer not null check(price>=0),cost bigint not null default 0);
create table payments (order_id text primary key references purchase_orders, intent text unique,provider_id text unique,reference text,proof text,qr text,status text not null default 'Pending',paid_at timestamptz);
create unique index reference_once on payments(upper(trim(reference))) where reference is not null;
create table inventory_items (id uuid primary key default gen_random_uuid(),product_id uuid not null references products,secret text unique,cost integer not null check(cost>=0),
 state text not null default 'Available' check(state in ('Available','Reserved','Sold')),created_at timestamptz not null default now());
create index stock_lookup on inventory_items(product_id,state);
create table stock_reservations (item_id uuid primary key references inventory_items,order_id text not null references purchase_orders);
create index reservation_order on stock_reservations(order_id);
create table customer_orders (id text primary key default new_order_id(),owner_id uuid not null references profiles,buyer text not null,total bigint not null check(total>=0),
 discount integer not null default 0, method text not null, instructions text not null default '',notes text not null default '',reference text,
 status text not null default 'Pending' check(status in ('Pending','Paid','Completed','Cancelled')),created_at timestamptz not null default now());
create table customer_order_items (order_id text primary key references customer_orders,product_id uuid not null references products,product_name text not null,qty integer not null check(qty>0),price integer not null check(price>=0),cost bigint not null);
create table reseller_inventory (item_id uuid primary key references inventory_items,owner_id uuid not null references profiles,order_id text not null references purchase_orders,
 price integer not null, customer_order text references customer_orders,state text not null default 'Available' check(state in ('Available','Reserved','Sold')));
create index reseller_stock_owner on reseller_inventory(owner_id,state);
create table payment_settings (owner_id uuid primary key references profiles,enabled boolean not null default false,gcash_name text not null default '',gcash_number text not null default '',gcash_qr text not null default '',
 bank_name text not null default '',bank_account text not null default '',bank_number text not null default '',bank_qr text not null default '',instructions text not null default '');
create table payment_webhook_events (id text primary key,event text not null,received_at timestamptz not null default now());
create table transactions (id uuid primary key default gen_random_uuid(),owner_id uuid not null references profiles,purchase_id text unique references purchase_orders,customer_id text unique references customer_orders,
 revenue bigint not null,cost bigint not null,created_at timestamptz not null default now(),check(num_nonnulls(purchase_id,customer_id)=1));
create table notifications (id uuid primary key default gen_random_uuid(),owner_id uuid not null references profiles,title text not null,body text not null,seen boolean not null default false,created_at timestamptz not null default now());
create table google_sheet_connections (owner_id uuid primary key references profiles,sheet_id text not null,refresh_token text not null,email text not null, synced_at timestamptz);
create table audit_logs (id bigint generated always as identity primary key,actor uuid references profiles,action text not null,detail text not null,created_at timestamptz not null default now());
create table rate_limits (key text primary key,started timestamptz not null,hits integer not null);
create index order_history on purchase_orders(owner_id,created_at desc);
create index orders_expiring on purchase_orders(expires_at) where status in ('Pending','Awaiting Payment');
create index customer_history on customer_orders(owner_id,created_at desc);
create index notifications_owner on notifications(owner_id,created_at desc);
create index ledger_time on transactions(created_at);
do $$ declare tab text;begin
 foreach tab in array array['profiles','games','categories','subtypes','products','inventory_items','stock_reservations','reseller_inventory','reseller_pricing','purchase_orders','purchase_order_items','customer_orders','customer_order_items','payments','payment_settings','payment_webhook_events','transactions','notifications','google_sheet_connections','audit_logs','rate_limits'] loop
 execute format('alter table %I enable row level security',tab);
 end loop;
end $$;
