begin;

-- Quem lança a coleta pode corrigi-la ou excluí-la mesmo depois dos valores.
-- Os valores (R$/kg e frete) continuam só dos administradores; o total é
-- recalculado e, ao excluir, os valores saem junto (on delete cascade).
drop policy calculation_memories_update on public.calculation_memories;
create policy calculation_memories_update on public.calculation_memories for update to authenticated
 using (public.can_use_calculation_memory())
 with check (public.can_use_calculation_memory());
drop policy calculation_memories_delete on public.calculation_memories;
create policy calculation_memories_delete on public.calculation_memories for delete to authenticated
 using (public.can_use_calculation_memory());

-- Se a coleta já tinha valores e um colaborador muda algo, os administradores
-- que recebem os avisos ficam sabendo, porque o total pode ter mudado.
create function public.notify_calculation_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 customer text;
 amount text := replace(rtrim(rtrim(new.weight::text, '0'), '.'), '.', ',') || case when new.weight_unit = 't' then ' t' else ' kg' end;
begin
 if old.valued_at is null or public.has_role(auth.uid(), 'admin')
  or (new.client_id, new.location, new.performed_on, new.residue, new.mtr_number, new.equipment_capacity, new.capacity_unit, new.weight, new.weight_unit)
   is not distinct from
   (old.client_id, old.location, old.performed_on, old.residue, old.mtr_number, old.equipment_capacity, old.capacity_unit, old.weight, old.weight_unit)
 then return new; end if;
 select c.name into customer from public.clients c where c.id = new.client_id;
 insert into public.notifications(user_id, type, title, body, metadata)
 select up.user_id, 'calculation_pending',
  'Coleta alterada · ' || coalesce(customer, 'Cliente'),
  'Já tinha valores. Agora: ' || new.residue || ' · ' || amount
   || case when new.mtr_number <> '' then ' · MTR ' || new.mtr_number else '' end || ' · ' || new.location,
  jsonb_build_object('memory_id', new.id, 'changed', true)
 from public.user_permissions up
 where 'calculation_values' = any(up.permissions)
  and public.has_role(up.user_id, 'admin')
  and up.user_id is distinct from auth.uid();
 return new;
end $$;
revoke all on function public.notify_calculation_changed() from public, anon, authenticated;
create trigger calculation_memories_notify_changed after update on public.calculation_memories
 for each row execute function public.notify_calculation_changed();

-- Coleta excluída: o aviso de "para valorar" dela some e, se já tinha valores
-- e quem excluiu não é administrador, o financeiro fica sabendo.
create function public.notify_calculation_deleted() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 customer text;
 amount text := replace(rtrim(rtrim(old.weight::text, '0'), '.'), '.', ',') || case when old.weight_unit = 't' then ' t' else ' kg' end;
begin
 update public.notifications set is_read = true
  where type = 'calculation_pending' and not is_read and metadata->>'memory_id' = old.id::text;
 if old.valued_at is null or public.has_role(auth.uid(), 'admin') then return old; end if;
 select c.name into customer from public.clients c where c.id = old.client_id;
 insert into public.notifications(user_id, type, title, body, metadata)
 select up.user_id, 'calculation_pending',
  'Coleta excluída · ' || coalesce(customer, 'Cliente'),
  'Já tinha valores. ' || to_char(old.performed_on, 'DD/MM/YYYY') || ' · ' || old.residue || ' · ' || amount
   || case when old.mtr_number <> '' then ' · MTR ' || old.mtr_number else '' end || ' · ' || old.location,
  jsonb_build_object('memory_id', old.id, 'deleted', true)
 from public.user_permissions up
 where 'calculation_values' = any(up.permissions)
  and public.has_role(up.user_id, 'admin')
  and up.user_id is distinct from auth.uid();
 return old;
end $$;
revoke all on function public.notify_calculation_deleted() from public, anon, authenticated;
create trigger calculation_memories_notify_deleted after delete on public.calculation_memories
 for each row execute function public.notify_calculation_deleted();

commit;
