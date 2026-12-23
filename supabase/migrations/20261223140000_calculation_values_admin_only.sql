begin;

-- Valores e PDF da Memória de cálculo são exclusivos dos administradores.
-- "calculation_values" deixa de ser um acesso de colaborador e passa a ser só a
-- escolha do administrador de receber os avisos de coletas para valorar.
create or replace function public.can_value_calculation_memory() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.has_role(auth.uid(),'admin')
$$;

create or replace function public.notify_calculation_pending() returns trigger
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
  and public.has_role(up.user_id, 'admin')
  and up.user_id is distinct from auth.uid();
 return new;
end $$;
revoke all on function public.notify_calculation_pending() from public, anon, authenticated;

commit;
