create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_key text not null,
  room_type text not null check (room_type in ('group','dm')),
  sender_id uuid not null references profiles(id) on delete cascade,
  recipient_id uuid references profiles(id) on delete cascade,
  body text not null default '',
  order_id text references purchase_orders(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_room_idx on chat_messages(room_key, created_at desc);
create index if not exists chat_messages_recipient_idx on chat_messages(recipient_id, created_at desc);

alter table chat_messages enable row level security;
