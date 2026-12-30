create table if not exists reseller_item_gallery (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  image_path text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists reseller_item_gallery_owner_idx
  on reseller_item_gallery(owner_id, product_id, created_at desc);

alter table reseller_item_gallery enable row level security;
