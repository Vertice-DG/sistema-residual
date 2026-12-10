begin;
create view public.receipt_contract_sources with (security_barrier=true) as
select p.id,p.number,p.year,p.client_id,p.client_name,p.template,coalesce(b.content,p.content) content, r.number contract_number, b.pickup_day, b.base_date, coalesce(b.exchanges,'[]'::jsonb) exchanges
from public.residual_contracts r join public.proposals p on p.id=r.proposal_id
left join public.approved_billing b on b.id=p.id
where public.has_app_permission('finance') and not public.has_role(auth.uid(),'client')
and exists(select from public.contract_signatures s where s.proposal_id=p.id and s.party='cliente')
and exists(select from public.contract_signatures s where s.proposal_id=p.id and s.party='residual');
revoke all on public.receipt_contract_sources from public,anon;
grant select on public.receipt_contract_sources to authenticated;
create table public.contract_receipts(
 id uuid primary key, proposal_id uuid not null references public.proposals on delete restrict, client_id uuid references public.clients,
 client_name text not null, contract_number text not null, service_on date not null,due_on date not null, paid_on date,
 amount_cents bigint not null check(amount_cents>0), lines jsonb not null check(jsonb_typeof(lines)='array' and jsonb_array_length(lines)>0),
 terms text not null, method text not null check(method in ('Boleto','Pix','Transferência')), pix text not null default '',
 created_at timestamptz not null default now(),check(paid_on is null or paid_on <= (now() at time zone 'America/Sao_Paulo')::date)
);
alter table public.contract_receipts enable row level security;
revoke all on public.contract_receipts from public,anon,authenticated;
grant select,insert,update(paid_on) on public.contract_receipts to authenticated;
create policy receipts_read on public.contract_receipts for select to authenticated using (
 (public.has_app_permission('finance') and not public.has_role(auth.uid(),'client')) or
 (public.has_role(auth.uid(),'client') and client_id=public.current_client_id()));
create policy receipts_create on public.contract_receipts for insert to authenticated with check(paid_on is null and exists(
 select from public.receipt_contract_sources p where p.id=proposal_id and p.client_id is not distinct from contract_receipts.client_id));
create policy receipts_settle on public.contract_receipts for update to authenticated using(public.has_app_permission('finance') and not public.has_role(auth.uid(),'client') and paid_on is null) with check(paid_on is not null);
create table public.contract_receipt_files(id uuid primary key, receipt_id uuid not null references public.contract_receipts,
 kind text not null, name text not null,content text not null check(length(content) between 4 and 11184812));
create index on public.contract_receipt_files(receipt_id);
alter table public.contract_receipt_files enable row level security;
revoke all on public.contract_receipt_files from public,anon,authenticated;
grant select,insert on public.contract_receipt_files to authenticated;
create policy receipt_files_read on public.contract_receipt_files for select to authenticated using(exists(select from public.contract_receipts r where r.id=receipt_id));
create policy receipt_files_add on public.contract_receipt_files for insert to authenticated with check(public.has_app_permission('finance') and not public.has_role(auth.uid(),'client') and exists(select from public.contract_receipts r where r.id=receipt_id));
create function public.register_receipt_with_files(receipt jsonb, files jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.contract_receipts select * from jsonb_populate_record(null::public.contract_receipts,receipt);
  insert into public.contract_receipt_files(id,receipt_id,kind,name,content)
    select f.id,(receipt->>'id')::uuid,f.kind,f.name,f.content from jsonb_to_recordset(files) as f(id uuid,kind text,name text,content text);
end $$;
revoke all on function public.register_receipt_with_files(jsonb,jsonb) from public,anon;
grant execute on function public.register_receipt_with_files(jsonb,jsonb) to authenticated;
create table public.received_supplier_notes(
 id uuid primary key, kind text not null,description text not null,counterparty text not null,value text not null,
 due_on text not null, name text not null,content text not null check(length(content) between 4 and 11184812),created_at timestamptz not null default now());
alter table public.received_supplier_notes enable row level security;
revoke all on public.received_supplier_notes from public,anon,authenticated;
grant select,insert on public.received_supplier_notes to authenticated;
create policy notes_finance on public.received_supplier_notes for all to authenticated using(public.has_app_permission('finance') and not public.has_role(auth.uid(),'client'))
with check(public.has_app_permission('finance') and not public.has_role(auth.uid(),'client'));
create view public.client_active_receipt_contracts with(security_barrier=true) as
select r.number,r.starts_on,r.ends_on,p.subject from public.residual_contracts r join public.proposals p on p.id=r.proposal_id
where public.has_role(auth.uid(),'client') and p.client_id=public.current_client_id()
and (now() at time zone 'America/Sao_Paulo')::date between r.starts_on and r.ends_on
and (select count(*) from public.contract_signatures s where s.proposal_id=p.id)=2;
revoke all on public.client_active_receipt_contracts from public,anon;
grant select on public.client_active_receipt_contracts to authenticated;
commit;
