begin;

-- Muitas vezes o cliente aprova a proposta e não assina contrato: a Residual
-- segue pelos valores e termos da proposta. Esse vínculo vira um registro do
-- tipo "proposal", que não exige assinatura (nada é marcado como assinado).
-- A cobrança fixa, a conferência de cobrança e o status "ativo" já respeitam
-- registros sem exigência de assinatura, como os PDFs anexados.
alter table public.residual_contracts drop constraint residual_contracts_document_kind_check;
alter table public.residual_contracts add constraint residual_contracts_document_kind_check
 check (document_kind in ('generated','attached','proposal'));

create function public.follow_by_proposal(target uuid, first_day date, last_day date, billing jsonb default null)
returns void language plpgsql security definer set search_path='' as $$
declare p public.proposals; existing public.residual_contracts; code text;
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege; end if;
 select * into p from public.proposals where id = target for update;
 if not found or p.status <> 'aprovada' then raise exception 'Só uma proposta aprovada pode seguir sem contrato.'; end if;
 if first_day is null or last_day is null or last_day < first_day then raise exception 'Confira as datas de vigência.'; end if;
 if billing is not null then
  if jsonb_typeof(billing) is distinct from 'object' or billing-array['mode','frequency','amount_cents','first_due','method']<>'{}'::jsonb
   or not billing ?& array['mode','frequency','amount_cents','first_due','method'] or billing->>'mode' is distinct from 'fixed'
   or coalesce(billing->>'frequency','') not in ('once','monthly') or coalesce(billing->>'method','') not in ('Boleto','Transferência')
   or coalesce(billing->>'amount_cents','') !~ '^[1-9][0-9]{0,10}$' or coalesce(billing->>'first_due','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  then raise exception 'Confira as condições do contas a receber.'; end if;
  perform (billing->>'first_due')::date;
 end if;
 select * into existing from public.residual_contracts where proposal_id = target;
 if found then
  -- Repetir o mesmo pedido (clique duplo, rede lenta) não duplica nada.
  if existing.document_kind = 'proposal' and existing.starts_on = first_day and existing.ends_on = last_day
   and (select b.config from public.contract_billing_rules b where b.contract_id = target) is not distinct from billing then return; end if;
  raise exception 'Esta proposta já tem contrato.';
 end if;
 code := 'RESD ' || lpad(p.number::text, 3, '0') || '/' || right(p.year::text, 2);
 insert into public.residual_contracts(proposal_id, number, body, creator, document_kind, requires_signature, starts_on, ends_on)
 values(target, 'Proposta ' || code,
  'Vínculo pela proposta ' || code || ', aprovada' || coalesce(' em ' || to_char(p.decided_on, 'DD/MM/YYYY'), '')
   || ', sem contrato assinado. Valem os valores e os termos da proposta aprovada, de '
   || to_char(first_day, 'DD/MM/YYYY') || ' a ' || to_char(last_day, 'DD/MM/YYYY') || '.',
  auth.uid(), 'proposal', false, first_day, last_day);
 if billing is not null then
  insert into public.contract_billing_rules(contract_id, config, actor) values(target, billing, auth.uid());
  perform public.generate_fixed_contract_receipts(target);
 end if;
end $$;
revoke all on function public.follow_by_proposal(uuid, date, date, jsonb) from public, anon;
grant execute on function public.follow_by_proposal(uuid, date, date, jsonb) to authenticated;

commit;
