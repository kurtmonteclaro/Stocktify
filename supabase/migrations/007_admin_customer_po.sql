-- 007_admin_customer_po.sql: Allow Admin direct customer orders to reserve/deduct inventory_items
alter table inventory_items add column if not exists customer_order text references customer_orders;
create index if not exists inventory_customer_order on inventory_items(customer_order) where customer_order is not null;
