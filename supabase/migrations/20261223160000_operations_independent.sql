begin;

-- O Operacional passa a trabalhar só com operações por cliente
-- (standalone_operations). Uma operação pode nascer programada (plano de
-- entrega no itinerário) ou já com a ficha de entrega. O vínculo com um
-- contrato é opcional e só de referência. As fichas antigas presas às
-- propostas (equipment_events) continuam guardadas, sem alteração.

alter table public.standalone_operations
 add column plan jsonb,
 add column route_position integer not null default 0,
 add column revision integer not null default 1;

-- Plano de entrega: data, horário opcional, endereço, equipamento, resíduo e observações.
create function public.check_operation_plan(plan jsonb) returns date
language plpgsql stable set search_path='' as $$
declare key text; day date;
begin
 if jsonb_typeof(plan) is distinct from 'object' or octet_length(plan::text) > 8000 then raise exception 'Programação inválida.'; end if;
 for key in select jsonb_object_keys(plan) loop
  if key not in ('date','time','address','equipment','residue','notes') or jsonb_typeof(plan->key) <> 'string' or length(plan->>key) > 1000 then raise exception 'Campo inválido.'; end if;
 end loop;
 if nullif(trim(plan->>'address'),'') is null or nullif(trim(plan->>'equipment'),'') is null then raise exception 'Informe o endereço e o equipamento.'; end if;
 if coalesce(plan->>'time','') <> '' and plan->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Confira o horário.'; end if;
 begin day := (plan->>'date')::date; exception when others then raise exception 'Informe a data da entrega.'; end;
 if day is null then raise exception 'Informe a data da entrega.'; end if;
 return day;
end $$;

create function public.schedule_operation(target uuid, customer uuid, plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 if exists(select 1 from public.standalone_operations where id = target) then return; end if;
 if not exists(select 1 from public.clients where id = customer) then raise exception 'Selecione o cliente.'; end if;
 perform public.check_operation_plan(plan);
 insert into public.standalone_operations(id, client_id, plan) values(target, customer, plan);
end $$;

create function public.update_operation_plan(target uuid, expected_revision integer, plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare current public.standalone_operations;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 select * into current from public.standalone_operations where id = target for update;
 if not found then raise exception 'Operação não encontrada.'; end if;
 if current.revision <> expected_revision then raise exception 'A programação mudou. Atualize a tela.'; end if;
 if exists(select 1 from public.standalone_operation_events where operation_id = target) then raise exception 'A entrega já foi registrada.'; end if;
 perform public.check_operation_plan(plan);
 update public.standalone_operations set plan = update_operation_plan.plan, revision = revision + 1,
  route_position = case when current.plan->>'date' = update_operation_plan.plan->>'date' then route_position else 0 end
 where id = target;
end $$;

-- A ficha de entrega de uma operação programada usa a mesma função das trocas e retiradas.
create or replace function public.complete_standalone_event(target uuid, request_id uuid, previous integer, action text, details jsonb, agreed numeric)
returns void language plpgsql security definer set search_path='' as $$
declare last_event public.standalone_operation_events; day date;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 perform 1 from public.standalone_operations where id = target for update;
 if not found then raise exception 'Operação não encontrada.'; end if;
 if exists(select 1 from public.standalone_operation_events where id = request_id and operation_id = target) then return; end if;
 select * into last_event from public.standalone_operation_events where operation_id = target order by seq desc limit 1;
 if coalesce(last_event.seq, 0) <> previous then raise exception 'A ficha foi atualizada. Reabra a operação.'; end if;
 if (last_event.id is null and action <> 'entrega') or (last_event.id is not null and (action not in ('troca','retirada') or last_event.kind = 'retirada')) then
  raise exception 'Operação fora de sequência.'; end if;
 day := public.check_operation_fields(details);
 if day > (now() at time zone 'America/Sao_Paulo')::date or day < last_event.service_day then raise exception 'Confira a data da execução.'; end if;
 if action = 'troca' and nullif(trim(details->>'replacement'),'') is null then raise exception 'Informe o equipamento deixado na troca.'; end if;
 insert into public.standalone_operation_events(id, operation_id, seq, kind, service_day, fields, amount, actor)
  values(request_id, target, coalesce(last_event.seq, 0) + 1, action, day, details, case when action = 'troca' then agreed end, auth.uid());
end $$;

create function public.reorder_operations_itinerary(day date, ordered_ids uuid[], expected_versions jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare item record; slot integer := 0;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 if day is null or cardinality(ordered_ids) not between 1 and 100 or jsonb_typeof(expected_versions) is distinct from 'object'
  or (select count(distinct x) from unnest(ordered_ids) x) <> cardinality(ordered_ids) then raise exception 'Itinerário inválido.'; end if;
 perform 1 from public.standalone_operations where id = any(ordered_ids) order by id for update;
 for item in select o.* from unnest(ordered_ids) with ordinality x(id, pos) left join public.standalone_operations o on o.id = x.id order by x.pos loop
  if item.id is null or item.plan->>'date' is distinct from day::text or item.revision is distinct from (expected_versions->>item.id::text)::integer then
   raise exception 'O itinerário mudou. Atualize a tela.'; end if;
  if exists(select 1 from public.standalone_operation_events where operation_id = item.id) then raise exception 'Retire as entregas concluídas antes de ordenar.'; end if;
  slot := slot + 1;
  update public.standalone_operations set route_position = slot, revision = revision + 1 where id = item.id;
 end loop;
end $$;

-- Vínculo opcional com um contrato do mesmo cliente, só como referência.
create function public.operation_client_contracts(customer uuid) returns table(proposal_id uuid, number text)
language sql stable security definer set search_path='' as $$
 select r.proposal_id, r.number from public.residual_contracts r join public.proposals p on p.id = r.proposal_id
 where p.client_id = customer and public.can_run_standalone_operations() order by r.created_at desc
$$;
create function public.link_operation_contract(target uuid, contract uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 if contract is not null and not exists(
  select 1 from public.standalone_operations o join public.proposals p on p.client_id = o.client_id
  join public.residual_contracts r on r.proposal_id = p.id where o.id = target and p.id = contract) then
  raise exception 'Escolha um contrato deste cliente.'; end if;
 update public.standalone_operations set proposal_id = contract where id = target;
 if not found then raise exception 'Operação não encontrada.'; end if;
end $$;

drop function public.standalone_operations_list();
create function public.standalone_operations_list() returns table(
 id uuid, number bigint, client_id uuid, client_name text, legal_name text, created_at timestamptz,
 status text, last_day date, delivered_on date, equipment text, address text,
 plan jsonb, route_position integer, revision integer, contract_id uuid, contract_number text)
language sql stable security definer set search_path='' as $$
 select o.id, o.number, o.client_id, c.name, c.legal_name, o.created_at,
  coalesce(l.kind, 'programada'), coalesce(l.service_day, (o.plan->>'date')::date), f.service_day,
  coalesce(nullif(l.fields->>'replacement',''), l.fields->>'equipment', o.plan->>'equipment'),
  coalesce(l.fields->>'address', o.plan->>'address'),
  o.plan, o.route_position, o.revision, o.proposal_id, r.number
 from public.standalone_operations o
 join public.clients c on c.id = o.client_id
 left join lateral (select * from public.standalone_operation_events e where e.operation_id = o.id order by e.seq desc limit 1) l on true
 left join public.standalone_operation_events f on f.operation_id = o.id and f.seq = 1
 left join public.residual_contracts r on r.proposal_id = o.proposal_id
 where public.can_run_standalone_operations()
 order by (l.kind = 'retirada') nulls first, coalesce(l.service_day, (o.plan->>'date')::date) desc, o.number desc
$$;

create table public.standalone_operation_photos (
 id uuid primary key,
 operation_id uuid not null references public.standalone_operations(id) on delete restrict,
 captured_at timestamptz not null,
 located_at timestamptz not null,
 latitude double precision not null check (latitude between -90 and 90),
 longitude double precision not null check (longitude between -180 and 180),
 accuracy_m double precision not null check (accuracy_m between 0 and 20000000),
 photo text not null check (length(photo) between 30 and 4000000 and photo like 'data:image/jpeg;base64,/9j/%'),
 recorded_by uuid not null default auth.uid(),
 recorded_at timestamptz not null default now(),
 check (abs(extract(epoch from located_at - captured_at)) <= 60)
);
create index standalone_operation_photos_order on public.standalone_operation_photos(operation_id, captured_at desc);
alter table public.standalone_operation_photos enable row level security;
revoke all on public.standalone_operation_photos from public, anon, authenticated;
grant select, insert(id, operation_id, captured_at, located_at, latitude, longitude, accuracy_m, photo) on public.standalone_operation_photos to authenticated;
grant all on public.standalone_operation_photos to service_role;
create policy operation_photo_read on public.standalone_operation_photos for select to authenticated
 using (public.can_run_standalone_operations());
create policy operation_photo_insert on public.standalone_operation_photos for insert to authenticated
 with check (recorded_by = auth.uid() and public.can_run_standalone_operations());

revoke all on function public.check_operation_plan(jsonb), public.schedule_operation(uuid,uuid,jsonb),
 public.update_operation_plan(uuid,integer,jsonb), public.reorder_operations_itinerary(date,uuid[],jsonb),
 public.operation_client_contracts(uuid), public.link_operation_contract(uuid,uuid),
 public.standalone_operations_list() from public, anon;
grant execute on function public.schedule_operation(uuid,uuid,jsonb), public.update_operation_plan(uuid,integer,jsonb),
 public.reorder_operations_itinerary(date,uuid[],jsonb), public.operation_client_contracts(uuid),
 public.link_operation_contract(uuid,uuid), public.standalone_operations_list() to authenticated;
notify pgrst, 'reload schema';

commit;
