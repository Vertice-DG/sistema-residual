begin;
-- Texto dos avisos financeiros no celular: a quantidade e a situação vão no título,
-- com singular e plural certos, e o corpo diz quais contas são (até 3, uma por
-- linha). A data já é mostrada pelo próprio celular.

-- Fonte única dos itens em aberto: a contagem e os nomes vêm da mesma lista.
create or replace function public.finance_due_items()
returns table(kind text, status text, due_on date, label text)
language sql stable security definer set search_path='' as $$
 with reference as (select (now() at time zone 'America/Sao_Paulo')::date as reference_day),
 open_items as (
  select 'payable'::text kind, a.due_on,
   coalesce(nullif(btrim(a.description),''),nullif(btrim(a.counterparty),''),'Conta sem descrição') label
  from public.enterprise_finance_accounts a
  where a.kind='payable' and a.deleted_at is null and a.settled_on is null
   and a.credit_card_id is null and a.amount_cents>0
   and coalesce(a.counterparty,'') not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
  union all
  select 'payable',min(a.due_on),'Fatura do cartão '||min(c.name)
  from public.enterprise_finance_accounts a join public.finance_credit_cards c on c.id=a.credit_card_id
  where a.kind='payable' and a.deleted_at is null and a.credit_card_id is not null and a.invoice_month is not null
  group by a.credit_card_id,a.invoice_month
  having sum(case when a.settled_on is null then a.amount_cents else 0 end)>0
  union all
  select 'receivable',r.due_on,r.client_name||' · contrato '||r.contract_number
  from public.contract_receipts r
  where r.paid_on is null and r.amount_cents>0 and r.client_name not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
 ) select kind,case when due_on<reference_day then 'overdue' when due_on=reference_day then 'today' else 'upcoming' end,due_on,label
 from open_items cross join reference where due_on<=reference_day+7
$$;

create or replace function public.finance_due_buckets()
returns table(kind text, status text, item_count bigint)
language sql stable security definer set search_path='' as $$
 select i.kind,i.status,count(*) from public.finance_due_items() i group by 1,2
$$;

create or replace function public.finance_due_copy(kind text, status text, n bigint, names text[])
returns table(title text, body text)
language sql immutable set search_path='' as $$
 select
  n || ' ' || case when n = 1 then 'conta' else 'contas' end
    || case kind when 'payable' then ' a pagar' else ' a receber' end
    || case status
         when 'overdue' then case when n = 1 then ' vencida' else ' vencidas' end
         when 'today' then case when n = 1 then ' vence hoje' else ' vencem hoje' end
         else ' nos próximos 7 dias' end,
  coalesce(
   (select string_agg('• '||case when length(x)>70 then left(x,69)||'…' else x end,E'\n' order by o)
    from unnest(names[1:3]) with ordinality u(x,o)),
   'Toque para ver quais são.')
  || case when n > 3 then E'\ne mais ' || (n-3) || case when n-3 = 1 then ' conta' else ' contas' end else '' end
$$;

create or replace function public.refresh_finance_due_notifications(include_upcoming boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare
 day date:=(now() at time zone 'America/Sao_Paulo')::date;
 reminder_window text:=floor(extract(epoch from now())/1200)::bigint::text;
 item record; recipient record; notice public.notifications;
 total integer:=0; path text; notice_title text; notice_body text; details jsonb; should_send boolean;
begin
 -- Os dois agendamentos podem coincidir às 8h. Uma janela só enfileira uma vez.
 perform pg_advisory_xact_lock(hashtextextended('residual-finance-push-reminders',0));
 for item in select * from public.finance_due_buckets()
  where include_upcoming or status in('overdue','today')
 loop
  path:=case item.kind when 'payable' then '/contas-a-pagar' else '/financeiro-propostas' end||'?status='||item.status;
  select c.title,c.body into notice_title,notice_body from public.finance_due_copy(item.kind,item.status,item.item_count,
   array(select i.label from public.finance_due_items() i where i.kind=item.kind and i.status=item.status order by i.due_on,i.label)) c;
  details:=jsonb_build_object('kind',item.kind,'status',item.status,'on',day,'path',path,'count',item.item_count);
  if item.status<>'upcoming' then details:=details||jsonb_build_object('reminder_window',reminder_window); end if;
  for recipient in select distinct ur.user_id from public.user_roles ur join auth.users u on u.id=ur.user_id
   where ur.role='admin' and not public.has_role(ur.user_id,'client') and (u.banned_until is null or u.banned_until<=now())
  loop
   select * into notice from public.notifications n where n.user_id=recipient.user_id and n.type='finance_due'
    and n.metadata->>'on'=day::text and n.metadata->>'kind'=item.kind and n.metadata->>'status'=item.status
    order by n.created_at,n.id limit 1 for update;
   if not found then
    -- O trigger existente enfileira o primeiro envio do dia por aparelho.
    insert into public.notifications(user_id,type,title,body,metadata)
    values(recipient.user_id,'finance_due',notice_title,notice_body,details);
    total:=total+1;
   else
    should_send:=item.status<>'upcoming' and notice.metadata->>'reminder_window' is distinct from reminder_window;
    -- O título traz a quantidade, então acompanha a mudança junto com o texto.
    update public.notifications set title=notice_title,body=notice_body,metadata=details where id=notice.id
     and (title is distinct from notice_title or body is distinct from notice_body or metadata is distinct from details);
    if should_send then
     -- Reutiliza o aviso e a fila: não acumula cópias no sino a cada 20 minutos.
     insert into public.push_deliveries(notification_id,subscription_id)
     select notice.id,s.id from public.push_subscriptions s where s.user_id=recipient.user_id
     on conflict(notification_id,subscription_id) do update set status='pending',attempts=0,
      available_at=now(),locked_at=null,lock_token=null,delivered_at=null,last_status=null;
     update public.notifications set pushed_at=null where id=notice.id;
     total:=total+1;
    end if;
   end if;
  end loop;
 end loop;
 perform public.request_push_delivery();
 return total;
end $$;

revoke all on function public.finance_due_items(),public.finance_due_buckets(),public.finance_due_copy(text,text,bigint,text[]) from public,anon,authenticated;
grant execute on function public.finance_due_items(),public.finance_due_buckets(),public.finance_due_copy(text,text,bigint,text[]) to service_role;
revoke all on function public.refresh_finance_due_notifications(boolean) from public,anon,authenticated;
grant execute on function public.refresh_finance_due_notifications(boolean) to service_role;
commit;
