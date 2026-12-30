-- 019_tester_accounts.sql: Tester resellers buy only from test_only products, never from real Admin supply
alter table products add column if not exists test_only boolean not null default false;
alter table profiles add column if not exists is_tester boolean not null default false;
