alter table reseller_inventory drop constraint if exists reseller_inventory_state_check;
alter table reseller_inventory add constraint reseller_inventory_state_check
  check (state in ('Available','Reserved','Sold','Defective','For Replacement','For Refund'));

alter table reseller_inventory
  add column if not exists notes text not null default '';

alter table defective_reports
  add column if not exists request_type text not null default 'DEFECTIVE'
  check (request_type in ('DEFECTIVE','FOR REPLACEMENT','FOR REFUND'));
