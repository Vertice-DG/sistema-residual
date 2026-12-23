begin;

-- Caçamba em cliente passa a apontar para o cadastro de clientes.
-- client_name continua guardando o nome exibido (cópia no momento do vínculo).
alter table public.dumpsters add column client_id uuid references public.clients(id) on delete set null;
create index dumpsters_client_idx on public.dumpsters(client_id);

-- Lista de clientes para o cadastro de caçambas, sem exigir o acesso à tela Clientes.
create function public.dumpster_clients() returns table(id uuid, name text, legal_name text)
language sql stable security definer set search_path='' as $$
 select c.id, c.name, c.legal_name from public.clients c
 where c.is_active and auth.uid() is not null and not public.has_role(auth.uid(),'client')
  and public.has_app_permission('dumpsters')
 order by c.name, c.id
$$;
revoke all on function public.dumpster_clients() from public, anon;
grant execute on function public.dumpster_clients() to authenticated;

commit;
