create table if not exists reseller_message_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  label text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists reseller_message_presets_owner_idx
  on reseller_message_presets(owner_id, created_at desc);

alter table reseller_message_presets enable row level security;
