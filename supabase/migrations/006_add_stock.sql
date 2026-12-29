-- 006_add_stock.sql: Min/max purchasable unit limits per product
alter table products add column if not exists min_units integer not null default 1;
alter table products add column if not exists max_units integer not null default 5000;
alter table products drop constraint if exists products_min_max_check;
alter table products add constraint products_min_max_check check (min_units >= 1 and max_units >= min_units);
