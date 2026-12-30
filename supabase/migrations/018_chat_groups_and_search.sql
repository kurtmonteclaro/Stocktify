create table if not exists chat_groups (
  id uuid primary key default gen_random_uuid(),
  room_key text not null unique,
  name text not null,
  created_by uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists chat_group_members (
  group_id uuid not null references chat_groups(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists chat_group_members_user_idx on chat_group_members(user_id);

alter table chat_groups enable row level security;
alter table chat_group_members enable row level security;
