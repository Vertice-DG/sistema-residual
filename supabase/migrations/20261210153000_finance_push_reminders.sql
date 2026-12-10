begin;

-- A mesma fonte atende ao resumo das 8h e aos lembretes de 20 minutos.
create function public.finance_due_buckets()
returns table(kind text, status text, item_count bigint)
language sql stable security definer set search_path='' as $$
 with reference as (select (now() at time zone 'America/Sao_Paulo')::date as reference_day),
 open_items as (
  select 'payable'::text kind, a.due_on from public.enterprise_finance_accounts a
  where a.kind='payable' and a.deleted_at is null and a.settled_on is null
   and a.credit_card_id is null and a.amount_cents>0
   and coalesce(a.counterparty,'') not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
  union all
  select 'payable',min(a.due_on) from public.enterprise_finance_accounts a
  where a.kind='payable' and a.deleted_at is null and a.credit_card_id is not null and a.invoice_month is not null
  group by a.credit_card_id,a.invoice_month
  having sum(case when a.settled_on is null then a.amount_cents else 0 end)>0
  union all
  select 'receivable',r.due_on from public.contract_receipts r
  where r.paid_on is null and r.amount_cents>0 and r.client_name not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
 ) select kind,case when due_on<reference_day then 'overdue' when due_on=reference_day then 'today' else 'upcoming' end,count(*)
 from open_items cross join reference where due_on<=reference_day+7 group by 1,2
$$;

-- Revalidar na reserva e no retry evita enviar lembretes já resolvidos ou antigos.
create function public.finance_push_is_current(metadata jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(metadata->>'on'=(now() at time zone 'America/Sao_Paulo')::date::text
  and (metadata->>'status'='upcoming' or metadata->>'reminder_window'=floor(extract(epoch from now())/1200)::bigint::text)
  and exists(select from public.finance_due_buckets() b
   where b.kind=metadata->>'kind' and b.status=metadata->>'status'),false)
$$;

create function public.refresh_finance_due_notifications(include_upcoming boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare
 day date:=(now() at time zone 'America/Sao_Paulo')::date;
 reminder_window text:=floor(extract(epoch from now())/1200)::bigint::text;
 item record; recipient record; notice public.notifications;
 total integer:=0; label text; path text; notice_body text; details jsonb; should_send boolean;
begin
 -- Os dois agendamentos podem coincidir às 8h. Uma janela só enfileira uma vez.
 perform pg_advisory_xact_lock(hashtextextended('residual-finance-push-reminders',0));
 for item in select * from public.finance_due_buckets()
  where include_upcoming or status in('overdue','today')
 loop
  label:=case item.status when 'overdue' then 'Vencidas' when 'today' then 'Vencem hoje' else 'Próximos 7 dias' end;
  path:=case item.kind when 'payable' then '/contas-a-pagar' else '/financeiro-propostas' end||'?status='||item.status;
  notice_body:=item.item_count||' conta(s) para acompanhar. Consulte os detalhes no sistema. Referência: '||to_char(day,'DD/MM/YYYY')||'.';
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
    values(recipient.user_id,'finance_due',case item.kind when 'payable' then 'Contas a pagar' else 'Contas a receber' end||' · '||label,notice_body,details);
    total:=total+1;
   else
    should_send:=item.status<>'upcoming' and notice.metadata->>'reminder_window' is distinct from reminder_window;
    update public.notifications set body=notice_body,metadata=details where id=notice.id and (body is distinct from notice_body or metadata is distinct from details);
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

create or replace function public.generate_finance_due_notifications() returns integer
language sql security definer set search_path='' as $$
 select public.refresh_finance_due_notifications(true)
$$;
create function public.generate_finance_due_reminders() returns integer
language sql security definer set search_path='' as $$
 select public.refresh_finance_due_notifications(false)
$$;

create or replace function public.request_push_delivery() returns void
language plpgsql security definer set search_path='' as $$
declare secret text; begin
 update public.push_deliveries d set status='failed',locked_at=null,lock_token=null
 from public.notifications n where d.notification_id=n.id and d.status in('pending','sending')
  and (n.created_at<=now()-interval '24 hours'
   or (d.attempts>=5 and d.locked_at<now()-interval '2 minutes')
   or (n.type='finance_due' and (not public.finance_push_is_current(n.metadata)
    or not public.has_role(n.user_id,'admin') or public.has_role(n.user_id,'client'))));
 if not exists(select from public.push_deliveries where (status='pending' and available_at<=now()) or (status='sending' and locked_at<now()-interval '2 minutes')) then return; end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='residual_push_webhook_secret';
 if secret is null then return; end if;
 perform net.http_post(url:='https://fjqexkzxvcflhvwsdzhc.supabase.co/functions/v1/send-push',
  body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),timeout_milliseconds:=10000);
exception when others then raise warning 'Não foi possível acionar a fila de notificações. O envio será tentado novamente.';
end $$;

create or replace function public.claim_push_deliveries() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; begin
 with candidates as (
  select d.id from public.push_deliveries d join public.notifications n on n.id=d.notification_id
  join public.push_subscriptions s on s.id=d.subscription_id and s.user_id=n.user_id
  join auth.users u on u.id=n.user_id
  where ((d.status='pending' and d.available_at<=now()) or (d.status='sending' and d.locked_at<now()-interval '2 minutes'))
   and d.attempts<5 and n.created_at>now()-interval '24 hours' and (u.banned_until is null or u.banned_until<=now())
   and (n.type<>'finance_due' or (public.has_role(n.user_id,'admin') and not public.has_role(n.user_id,'client') and public.finance_push_is_current(n.metadata)))
  order by d.available_at,d.id limit 20 for update of d skip locked
 ), claimed as (
  update public.push_deliveries d set status='sending',attempts=d.attempts+1,locked_at=now(),lock_token=gen_random_uuid()
  from candidates c where d.id=c.id returning d.*
 ) select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'token',d.lock_token,'subscription_id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
  'notification_id',n.id,'user_id',n.user_id,'type',n.type,'task_id',n.task_id,'title',n.title,'body',n.body,'metadata',n.metadata)),'[]'::jsonb)
 into result from claimed d join public.push_subscriptions s on s.id=d.subscription_id join public.notifications n on n.id=d.notification_id;
 return result;
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p where p.pronamespace='public'::regnamespace
  and p.proname in('finance_due_buckets','finance_push_is_current','refresh_finance_due_notifications',
   'generate_finance_due_notifications','generate_finance_due_reminders','request_push_delivery','claim_push_deliveries')
 loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;

-- O resumo completo permanece às 8h (11h UTC). Urgências: :00, :20 e :40.
select cron.schedule('residual-finance-due-alerts','0 11 * * *','select public.generate_finance_due_notifications();');
select cron.schedule('residual-finance-due-reminders','*/20 * * * *','select public.generate_finance_due_reminders();');
notify pgrst,'reload schema';
commit;
