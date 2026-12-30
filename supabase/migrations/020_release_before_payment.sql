-- 020_release_before_payment.sql: When a seller hands over the code before the customer has paid
alter table customer_orders add column if not exists released_at timestamptz;
