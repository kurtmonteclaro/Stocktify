-- 023_buyer_link.sql: The buyer's Facebook link on a customer order, saved by the seller and visible to Admin
alter table customer_orders add column if not exists buyer_link text not null default '';
