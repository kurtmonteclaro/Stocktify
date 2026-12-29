-- 011_reseller_preapproval.sql: Allow Admin to pre-approve specific resellers for automatic order confirmation
alter table profiles add column if not exists pre_approved boolean not null default false;
