begin;
-- Deliberately separate signature, administrative dispatch and physical delivery.
create table public.contract_delivery_dispatches (
 proposal_id uuid primary key references public.residual_contracts(proposal_id) on delete restrict,
 plan jsonb not null check(jsonb_typeof(plan)='object'),
 dispatched_at timestamptz not null default now(),
 actor uuid not null
);
alter table public.contract_delivery_dispatches enable row level security;
revoke all on public.contract_delivery_dispatches from public,anon,authenticated;
grant select on public.contract_delivery_dispatches to authenticated;
create policy internal_delivery_dispatch_read on public.contract_delivery_dispatches for select to authenticated
using (not public.has_role(auth.uid(),'client') and (public.has_app_permission('proposals') or public.has_app_permission('operations')));

create function public.dispatch_contract_delivery(target uuid,details jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare key text; existing jsonb;
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege; end if;
 perform 1 from public.proposals where id=target and status='aprovada' for update;
 if not found then raise exception 'A proposta precisa estar aprovada.'; end if;
 perform 1 from public.residual_contracts where proposal_id=target for update;
 if not found or not exists(select from public.contract_signatures where proposal_id=target and party='cliente') then
   raise exception 'Aguarde a assinatura do cliente.'; end if;
 if jsonb_typeof(details) is distinct from 'object' or octet_length(details::text)>5000 then raise exception 'Ficha inválida.'; end if;
 for key in select jsonb_object_keys(details) loop
  if key not in ('cep','street','number','complement','district','city','uf','date','time','equipment')
   or jsonb_typeof(details->key)<>'string' or length(details->>key)>250 then raise exception 'Campo inválido.'; end if;
 end loop;
 foreach key in array array['cep','street','number','district','city','uf','date','equipment'] loop
  if nullif(trim(details->>key),'') is null then raise exception 'Preencha endereço, equipamento e data.'; end if;
 end loop;
 if details->>'cep' !~ '^[0-9]{5}-?[0-9]{3}$' or details->>'uf' !~ '^[A-Z]{2}$'
  or details->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  or (coalesce(details->>'time','')<>'' and details->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then raise exception 'Confira CEP, UF, data e horário.'; end if;
 perform (details->>'date')::date;
 select plan into existing from public.contract_delivery_dispatches where proposal_id=target;
 if found then
  if existing=details then return; end if;
  raise exception 'Este contrato já foi encaminhado. Atualize a tela.';
 end if;
 if exists(select from public.equipment_events where proposal_id=target and kind='entrega') then raise exception 'A entrega já foi realizada.'; end if;
 insert into public.contract_delivery_dispatches(proposal_id,plan,actor) values(target,details,auth.uid());
end $$;
revoke all on function public.dispatch_contract_delivery(uuid,jsonb) from public,anon;
grant execute on function public.dispatch_contract_delivery(uuid,jsonb) to authenticated;

create view public.pending_contract_deliveries with(security_barrier=true) as
select r.* from public.contract_register r
where r.customer_signer is not null
and not exists(select from public.contract_delivery_dispatches d where d.proposal_id=r.proposal_id)
and not exists(select from public.equipment_events e where e.proposal_id=r.proposal_id and e.kind='entrega');
revoke all on public.pending_contract_deliveries from public,anon,authenticated;
grant select on public.pending_contract_deliveries to authenticated;

create or replace view public.delivery_workspace with(security_barrier=true) as
select q.*, c.address as registered_address,p.client_contact,p.client_phone,e.id is not null as delivered,
 e.service_day as delivery_day,e.fields->>'address' as delivered_address,e.fields->>'equipment' as delivered_equipment,
 d.plan as delivery_plan
from public.equipment_queue q join public.proposals p on p.id=q.id left join public.clients c on c.id=p.client_id
left join public.equipment_events e on e.proposal_id=q.id and e.kind='entrega'
left join public.contract_delivery_dispatches d on d.proposal_id=q.id
where e.id is not null or (d.proposal_id is not null and exists(select from public.contract_signatures s where s.proposal_id=q.id and s.party='cliente'));

create function public.require_dispatched_delivery() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.kind='entrega' and (
 not exists(select from public.contract_delivery_dispatches where proposal_id=new.proposal_id)
 or not exists(select from public.contract_signatures where proposal_id=new.proposal_id and party='cliente')) then
 raise exception 'Assine o contrato e encaminhe a ficha de entrega antes de concluir a entrega.';
 end if;
 return new;
end $$;
revoke all on function public.require_dispatched_delivery() from public,anon,authenticated;
create trigger require_dispatched_delivery before insert on public.equipment_events for each row execute function public.require_dispatched_delivery();
notify pgrst,'reload schema';
commit;
