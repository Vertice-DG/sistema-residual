begin;

-- Caçambas que já estavam no cliente antes do sistema: a operação pode começar
-- direto por uma troca ou uma retirada, sem ficha de entrega.
-- Repetir o mesmo pedido não duplica.
create function public.start_standalone_operation(customer uuid, request_id uuid, action text, details jsonb, agreed numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare day date; created uuid;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 select e.operation_id into created from public.standalone_operation_events e where e.id = request_id;
 if found then return created; end if;
 if action not in ('entrega','troca','retirada') then raise exception 'Operação fora de sequência.'; end if;
 if not exists(select 1 from public.clients where id = customer) then raise exception 'Selecione o cliente.'; end if;
 day := public.check_operation_fields(details);
 if day > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'Confira a data da execução.'; end if;
 if action = 'troca' and nullif(trim(details->>'replacement'),'') is null then raise exception 'Informe o equipamento deixado na troca.'; end if;
 if agreed is not null and (action <> 'troca' or agreed < 0 or agreed > 99999999) then raise exception 'Confira o valor da troca.'; end if;
 insert into public.standalone_operations(client_id) values(customer) returning id into created;
 insert into public.standalone_operation_events(id, operation_id, seq, kind, service_day, fields, amount, actor)
  values(request_id, created, 1, action, day, details, case when action = 'troca' then agreed end, auth.uid());
 return created;
end $$;
revoke all on function public.start_standalone_operation(uuid, uuid, text, jsonb, numeric) from public, anon;
grant execute on function public.start_standalone_operation(uuid, uuid, text, jsonb, numeric) to authenticated;

-- "Entregue em" passa a vir só de uma ficha de entrega de verdade.
create or replace function public.standalone_operations_list() returns table(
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
 left join public.standalone_operation_events f on f.operation_id = o.id and f.seq = 1 and f.kind = 'entrega'
 left join public.residual_contracts r on r.proposal_id = o.proposal_id
 where public.can_run_standalone_operations()
 order by (l.kind = 'retirada') nulls first, coalesce(l.service_day, (o.plan->>'date')::date) desc, o.number desc
$$;

commit;
