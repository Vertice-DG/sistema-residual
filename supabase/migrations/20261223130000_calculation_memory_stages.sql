begin;

-- Memória de cálculo em duas etapas:
--  * Coleta (acesso calculation_memory): cliente, local, data, resíduo, MTR,
--    capacidade e peso. Nunca lê valores.
--  * Valores (acesso calculation_values): valor por kg e frete, numa tabela
--    separada que só esse acesso enxerga. Administradores têm os dois.
-- Cada coleta nova avisa, no sino e no celular, somente quem tem o acesso
-- Valores marcado explicitamente na tela de usuários.

drop policy calculation_memories_read on public.calculation_memories;
drop policy calculation_memories_insert on public.calculation_memories;
drop policy calculation_memories_update on public.calculation_memories;
drop policy calculation_memories_delete on public.calculation_memories;
alter table public.calculation_memories
 drop column total, drop column residue_total, drop column price_per_kg, drop column freight,
 add column valued_at timestamptz;

create table public.calculation_memory_values (
 memory_id uuid primary key references public.calculation_memories(id) on delete cascade,
 price_per_kg numeric(14,4) not null check(price_per_kg >= 0 and price_per_kg::text <> 'NaN'),
 freight numeric(12,2) not null default 0 check(freight >= 0 and freight::text <> 'NaN'),
 valued_by uuid default auth.uid() references auth.users(id) on delete set null,
 valued_at timestamptz not null default now()
);

create or replace function public.can_use_calculation_memory() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client')
  and (public.has_app_permission('calculation_memory') or public.has_app_permission('calculation_values'))
$$;
create function public.can_value_calculation_memory() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client')
  and public.has_app_permission('calculation_values')
$$;

-- Coleta: quem tem só a Coleta corrige ou exclui enquanto não houver valores.
create policy calculation_memories_read on public.calculation_memories for select to authenticated
 using (public.can_use_calculation_memory());
create policy calculation_memories_insert on public.calculation_memories for insert to authenticated
 with check (public.can_use_calculation_memory() and created_by = auth.uid() and proposal_id is null and valued_at is null);
create policy calculation_memories_update on public.calculation_memories for update to authenticated
 using (public.can_value_calculation_memory() or (public.can_use_calculation_memory() and valued_at is null))
 with check (public.can_use_calculation_memory());
create policy calculation_memories_delete on public.calculation_memories for delete to authenticated
 using (public.can_value_calculation_memory() or (public.can_use_calculation_memory() and valued_at is null));
revoke update on public.calculation_memories from authenticated;
grant update(client_id, location, performed_on, residue, mtr_number, equipment_capacity, capacity_unit, weight, weight_unit)
 on public.calculation_memories to authenticated;

alter table public.calculation_memory_values enable row level security;
revoke all on public.calculation_memory_values from public, anon, authenticated;
grant select, insert, delete on public.calculation_memory_values to authenticated;
grant update(price_per_kg, freight) on public.calculation_memory_values to authenticated;
grant all on public.calculation_memory_values to service_role;
create policy calculation_values_read on public.calculation_memory_values for select to authenticated
 using (public.can_value_calculation_memory());
create policy calculation_values_insert on public.calculation_memory_values for insert to authenticated
 with check (public.can_value_calculation_memory() and valued_by = auth.uid());
create policy calculation_values_update on public.calculation_memory_values for update to authenticated
 using (public.can_value_calculation_memory()) with check (public.can_value_calculation_memory());
create policy calculation_values_delete on public.calculation_memory_values for delete to authenticated
 using (public.can_value_calculation_memory());

-- Totais calculados a partir do peso da coleta; a view respeita o RLS das duas tabelas.
create view public.calculation_memory_totals with (security_invoker = true) as
 select v.memory_id, v.price_per_kg, v.freight, v.valued_at,
  round(m.weight_kg * v.price_per_kg, 2) as residue_total,
  round(m.weight_kg * v.price_per_kg, 2) + v.freight as total
 from public.calculation_memory_values v join public.calculation_memories m on m.id = v.memory_id;
revoke all on public.calculation_memory_totals from public, anon, authenticated;
grant select on public.calculation_memory_totals to authenticated;

-- Situação visível para a Coleta sem revelar valores; ao valorar, os avisos
-- pendentes daquela coleta deixam de aparecer como não lidos.
create function public.sync_calculation_memory_valued() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'DELETE' then
  update public.calculation_memories set valued_at = null where id = old.memory_id;
  return old;
 end if;
 update public.calculation_memories set valued_at = new.valued_at where id = new.memory_id;
 update public.notifications set is_read = true
  where type = 'calculation_pending' and not is_read and metadata->>'memory_id' = new.memory_id::text;
 return new;
end $$;
create trigger calculation_memory_values_sync after insert or delete on public.calculation_memory_values
 for each row execute function public.sync_calculation_memory_valued();

create function public.notify_calculation_pending() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 customer text;
 amount text := replace(rtrim(rtrim(new.weight::text, '0'), '.'), '.', ',') || case when new.weight_unit = 't' then ' t' else ' kg' end;
begin
 select c.name into customer from public.clients c where c.id = new.client_id;
 insert into public.notifications(user_id, type, title, body, metadata)
 select up.user_id, 'calculation_pending',
  'Coleta para valorar · ' || coalesce(customer, 'Cliente'),
  new.residue || ' · ' || amount || case when new.mtr_number <> '' then ' · MTR ' || new.mtr_number else '' end || ' · ' || new.location,
  jsonb_build_object('memory_id', new.id)
 from public.user_permissions up
 where 'calculation_values' = any(up.permissions)
  and up.user_id is distinct from auth.uid()
  and not public.has_role(up.user_id, 'client');
 return new;
end $$;
create trigger calculation_memories_notify_pending after insert on public.calculation_memories
 for each row execute function public.notify_calculation_pending();

revoke all on function public.sync_calculation_memory_valued(), public.notify_calculation_pending() from public, anon, authenticated;
revoke all on function public.can_value_calculation_memory() from public, anon;
grant execute on function public.can_value_calculation_memory() to authenticated;

commit;
