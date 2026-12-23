begin;

-- Operações avulsas: entrega, trocas e retirada de equipamento sem proposta nem
-- contrato. Só registro operacional: não entram no faturamento nem no
-- financeiro (por isso ficam fora de equipment_events). proposal_id fica vazio
-- até existir o vínculo com uma proposta/contrato.
create table public.standalone_operations (
 id uuid primary key default gen_random_uuid(),
 number bigint generated always as identity unique,
 client_id uuid not null references public.clients(id) on delete restrict,
 proposal_id uuid references public.proposals(id) on delete set null,
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now()
);
create table public.standalone_operation_events (
 id uuid primary key,
 operation_id uuid not null references public.standalone_operations(id) on delete restrict,
 seq integer not null,
 kind text not null check(kind in ('entrega','troca','retirada')),
 service_day date not null,
 fields jsonb not null,
 amount numeric(12,2) check(amount >= 0 and amount = round(amount, 2)),
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(operation_id, seq),
 check(kind = 'troca' or amount is null)
);
create index standalone_operations_client_idx on public.standalone_operations(client_id);
alter table public.standalone_operations enable row level security;
alter table public.standalone_operation_events enable row level security;
revoke all on public.standalone_operations, public.standalone_operation_events from public, anon, authenticated;
grant all on public.standalone_operations, public.standalone_operation_events to service_role;

create function public.can_run_standalone_operations() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client') and public.has_app_permission('operations')
$$;

-- Mesmas regras de campos das fichas das propostas.
create function public.check_operation_fields(details jsonb) returns date
language plpgsql stable set search_path='' as $$
declare key text; day date;
begin
 if jsonb_typeof(details) is distinct from 'object' or octet_length(details::text) > 240000 then raise exception 'Ficha inválida.'; end if;
 for key in select jsonb_object_keys(details) loop
  if jsonb_typeof(details->key) <> 'string' then raise exception 'Campo inválido.'; end if;
  if key in ('driverSignature','clientSignature') then
   if details->>key <> '' and (length(details->>key) > 100000 or details->>key !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$') then raise exception 'Assinatura inválida.'; end if;
  elsif key not in ('company','address','equipment','day','residue','notes','driver','clientSigner','replacement') or length(details->>key) > 1000 then raise exception 'Campo inválido.'; end if;
 end loop;
 foreach key in array array['company','equipment','address','day'] loop
  if nullif(trim(details->>key),'') is null then raise exception 'Preencha empresa, equipamento, endereço e data.'; end if;
 end loop;
 begin day := (details->>'day')::date; exception when others then raise exception 'Confira a data da execução.'; end;
 return day;
end $$;

-- Clientes e endereços cadastrados, para quem tem o Operacional.
create function public.standalone_operation_clients() returns table(id uuid, name text, legal_name text, addresses text[])
language sql stable security definer set search_path='' as $$
 select c.id, c.name, c.legal_name,
  array(select distinct a from unnest(array[c.address] || array(select b.address from public.client_branches b where b.client_id = c.id and b.is_active)) a where nullif(trim(a),'') is not null order by a)
 from public.clients c where public.can_run_standalone_operations() order by c.name, c.id
$$;

-- Cria a operação junto com a ficha de entrega. Repetir o mesmo pedido não duplica.
create function public.create_standalone_operation(customer uuid, request_id uuid, details jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare day date; created uuid;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 select e.operation_id into created from public.standalone_operation_events e where e.id = request_id;
 if found then return created; end if;
 if not exists(select 1 from public.clients where id = customer) then raise exception 'Selecione o cliente.'; end if;
 day := public.check_operation_fields(details);
 if day > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'Confira a data da execução.'; end if;
 insert into public.standalone_operations(client_id) values(customer) returning id into created;
 insert into public.standalone_operation_events(id, operation_id, seq, kind, service_day, fields, actor)
  values(request_id, created, 1, 'entrega', day, details, auth.uid());
 return created;
end $$;

create function public.complete_standalone_event(target uuid, request_id uuid, previous integer, action text, details jsonb, agreed numeric)
returns void language plpgsql security definer set search_path='' as $$
declare last_event public.standalone_operation_events; day date;
begin
 if not public.can_run_standalone_operations() then raise insufficient_privilege; end if;
 perform 1 from public.standalone_operations where id = target for update;
 if not found then raise exception 'Operação avulsa não encontrada.'; end if;
 if exists(select 1 from public.standalone_operation_events where id = request_id and operation_id = target) then return; end if;
 select * into last_event from public.standalone_operation_events where operation_id = target order by seq desc limit 1;
 if coalesce(last_event.seq, 0) <> previous then raise exception 'A ficha foi atualizada. Reabra a operação.'; end if;
 if action not in ('troca','retirada') or last_event.kind = 'retirada' then raise exception 'Operação fora de sequência.'; end if;
 day := public.check_operation_fields(details);
 if day > (now() at time zone 'America/Sao_Paulo')::date or day < last_event.service_day then raise exception 'Confira a data da execução.'; end if;
 if action = 'troca' and nullif(trim(details->>'replacement'),'') is null then raise exception 'Informe o equipamento entregue na troca.'; end if;
 insert into public.standalone_operation_events(id, operation_id, seq, kind, service_day, fields, amount, actor)
  values(request_id, target, last_event.seq + 1, action, day, details, case when action = 'troca' then agreed end, auth.uid());
end $$;

create function public.standalone_history(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'seq', e.seq, 'fields', e.fields, 'amount', e.amount) order by e.seq), '[]'::jsonb)
 from public.standalone_operation_events e where e.operation_id = target and public.can_run_standalone_operations()
$$;

create function public.standalone_operations_list() returns table(
 id uuid, number bigint, client_id uuid, client_name text, legal_name text, created_at timestamptz,
 last_kind text, last_day date, delivered_on date, equipment text, address text)
language sql stable security definer set search_path='' as $$
 select o.id, o.number, o.client_id, c.name, c.legal_name, o.created_at,
  l.kind, l.service_day, f.service_day,
  coalesce(nullif(l.fields->>'replacement',''), l.fields->>'equipment'), l.fields->>'address'
 from public.standalone_operations o
 join public.clients c on c.id = o.client_id
 join lateral (select * from public.standalone_operation_events e where e.operation_id = o.id order by e.seq desc limit 1) l on true
 join public.standalone_operation_events f on f.operation_id = o.id and f.seq = 1
 where public.can_run_standalone_operations()
 order by (l.kind = 'retirada'), l.service_day desc, o.number desc
$$;

revoke all on function public.can_run_standalone_operations(), public.check_operation_fields(jsonb),
 public.standalone_operation_clients(), public.create_standalone_operation(uuid,uuid,jsonb),
 public.complete_standalone_event(uuid,uuid,integer,text,jsonb,numeric), public.standalone_history(uuid),
 public.standalone_operations_list() from public, anon;
grant execute on function public.standalone_operation_clients(), public.create_standalone_operation(uuid,uuid,jsonb),
 public.complete_standalone_event(uuid,uuid,integer,text,jsonb,numeric), public.standalone_history(uuid),
 public.standalone_operations_list() to authenticated;
notify pgrst, 'reload schema';

commit;
