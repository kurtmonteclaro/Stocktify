-- 012_reseller_sell_price.sql: Allow resellers to save a default selling price per product
alter table reseller_instructions add column if not exists sell_price integer check (sell_price is null or sell_price >= 0);
