-- 008_transaction_notes.sql: Allow resellers to persist custom notes on purchase orders
alter table purchase_orders add column if not exists notes text not null default '';
