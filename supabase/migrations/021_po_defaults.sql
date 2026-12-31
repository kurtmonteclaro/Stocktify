-- 021_po_defaults.sql: Saved quantity limits per seller and item, and Cash for direct sales to resellers
alter table reseller_instructions add column if not exists min_qty integer check (min_qty is null or min_qty >= 1);
alter table reseller_instructions add column if not exists max_qty integer check (max_qty is null or max_qty >= 1);
alter table purchase_orders drop constraint if exists purchase_orders_method_check;
alter table purchase_orders add constraint purchase_orders_method_check
  check (method in ('QR Ph', 'Manual GCash', 'Manual Bank', 'GCash', 'Maya', 'MariBank', 'Metrobank', 'Cash'));
