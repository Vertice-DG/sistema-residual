-- Proposta aceita: avisa administradores e quem criou a proposta, no sino e no
-- celular (o trigger de notifications já transforma cada aviso em push).
-- Quem registrou a aprovação não recebe aviso da própria ação.
begin;

create or replace function public.notify_proposal_accepted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  code text := 'RESD ' || lpad(new.number::text, 3, '0') || '/' || lpad((new.year % 100)::text, 2, '0');
begin
  insert into public.notifications(user_id, type, title, body, metadata)
  select distinct recipient, 'proposal_accepted', 'Proposta aceita · ' || code,
         new.client_name || ' aceitou a proposta ' || code || '.',
         jsonb_build_object('proposal_id', new.id)
  from (
    select new.created_by as recipient
    union select ur.user_id from public.user_roles ur where ur.role = 'admin'
  ) r
  where recipient is not null
    and recipient is distinct from auth.uid()
    and not public.has_role(recipient, 'client');
  return new;
end $$;

revoke all on function public.notify_proposal_accepted() from public, anon, authenticated;

drop trigger if exists proposals_notify_accepted on public.proposals;
create trigger proposals_notify_accepted
  after update of status on public.proposals
  for each row
  when (new.status = 'aprovada' and old.status is distinct from 'aprovada')
  execute function public.notify_proposal_accepted();

commit;
