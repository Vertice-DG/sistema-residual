begin;

-- Memória de cálculo: fluxo próprio da Residual, por cliente e independente do
-- financeiro. proposal_id fica vazio até existir o vínculo com proposta/contrato.
create table public.calculation_memories (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.clients(id) on delete restrict,
 proposal_id uuid references public.proposals(id) on delete set null,
 location text not null check(length(btrim(location)) between 1 and 300),
 performed_on date not null,
 residue text not null check(length(btrim(residue)) between 1 and 200),
 mtr_number text not null default '' check(length(mtr_number) <= 60),
 equipment_capacity numeric(12,3) check(equipment_capacity >= 0 and equipment_capacity::text <> 'NaN'),
 capacity_unit text check(capacity_unit in ('m³','litros','toneladas')),
 weight numeric(14,3) not null check(weight > 0 and weight::text <> 'NaN'),
 weight_unit text not null check(weight_unit in ('kg','t')),
 price_per_kg numeric(14,4) not null check(price_per_kg >= 0 and price_per_kg::text <> 'NaN'),
 freight numeric(12,2) not null default 0 check(freight >= 0 and freight::text <> 'NaN'),
 weight_kg numeric(17,3) generated always as (round(case when weight_unit = 't' then weight * 1000 else weight end, 3)) stored,
 residue_total numeric(18,2) generated always as (round(round(case when weight_unit = 't' then weight * 1000 else weight end, 3) * price_per_kg, 2)) stored,
 total numeric(18,2) generated always as (round(round(case when weight_unit = 't' then weight * 1000 else weight end, 3) * price_per_kg, 2) + freight) stored,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check((equipment_capacity is null) = (capacity_unit is null))
);
create index calculation_memories_client_idx on public.calculation_memories(client_id, performed_on desc);
create index calculation_memories_date_idx on public.calculation_memories(performed_on desc, created_at desc);

create function public.can_use_calculation_memory() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client')
  and public.has_app_permission('calculation_memory')
$$;

create function public.touch_calculation_memory() returns trigger
language plpgsql set search_path='' as $$
begin new.updated_at := now(); return new; end $$;
create trigger calculation_memories_touch before update on public.calculation_memories
 for each row execute function public.touch_calculation_memory();

-- Lista de clientes para o formulário, sem exigir o acesso à tela Clientes.
create function public.calculation_memory_clients() returns table(id uuid, name text, legal_name text)
language sql stable security definer set search_path='' as $$
 select c.id, c.name, c.legal_name from public.clients c
 where public.can_use_calculation_memory() order by c.name, c.id
$$;

alter table public.calculation_memories enable row level security;
revoke all on public.calculation_memories from public, anon, authenticated;
grant select, insert, delete on public.calculation_memories to authenticated;
grant update(client_id, location, performed_on, residue, mtr_number, equipment_capacity, capacity_unit, weight, weight_unit, price_per_kg, freight)
 on public.calculation_memories to authenticated;
grant all on public.calculation_memories to service_role;
create policy calculation_memories_read on public.calculation_memories for select to authenticated
 using (public.can_use_calculation_memory());
create policy calculation_memories_insert on public.calculation_memories for insert to authenticated
 with check (public.can_use_calculation_memory() and created_by = auth.uid() and proposal_id is null);
create policy calculation_memories_update on public.calculation_memories for update to authenticated
 using (public.can_use_calculation_memory()) with check (public.can_use_calculation_memory());
create policy calculation_memories_delete on public.calculation_memories for delete to authenticated
 using (public.can_use_calculation_memory());

revoke all on function public.can_use_calculation_memory(), public.calculation_memory_clients() from public, anon;
grant execute on function public.can_use_calculation_memory(), public.calculation_memory_clients() to authenticated;

commit;
