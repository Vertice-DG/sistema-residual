begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- O navegador só lê/remove os próprios avisos e altera a marca de leitura.
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
do $$ declare p record; c record; begin
 for p in select policyname from pg_policies where schemaname='public' and tablename='notifications' loop
  execute format('drop policy %I on public.notifications',p.policyname);
 end loop;
 for c in select column_name from information_schema.columns where table_schema='public' and table_name='notifications' loop
  execute format('revoke insert (%I), update (%I), references (%I) on public.notifications from public,anon,authenticated',c.column_name,c.column_name,c.column_name);
 end loop;
end $$;
grant select,delete,update(is_read) on public.notifications to authenticated;
grant all on public.notifications to service_role;
create policy notifications_read_own on public.notifications for select to authenticated using(user_id=auth.uid());
create policy notifications_delete_own on public.notifications for delete to authenticated using(user_id=auth.uid());
create policy notifications_read_flag_own on public.notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
alter table public.notifications add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.notifications add column if not exists pushed_at timestamptz;

create table public.push_subscriptions(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
 endpoint text not null unique, p256dh text not null, auth text not null, user_agent text,
 created_at timestamptz not null default now(), last_used_at timestamptz not null default now()
);
create index on public.push_subscriptions(user_id);
create table public.push_deliveries(
 id uuid primary key default gen_random_uuid(), notification_id uuid not null references public.notifications on delete cascade,
 subscription_id uuid not null references public.push_subscriptions on delete cascade,
 status text not null default 'pending' check(status in('pending','sending','sent','failed')),
 attempts integer not null default 0, available_at timestamptz not null default now(),
 locked_at timestamptz, lock_token uuid, delivered_at timestamptz, last_status integer,
 unique(notification_id,subscription_id)
);
create index on public.push_deliveries(status,available_at);
create table public.push_test_limits(user_id uuid primary key references auth.users on delete cascade,last_sent_at timestamptz not null);
create table public.notification_daily_events(event_key text primary key,created_at timestamptz not null default now());
do $$ declare t text; begin
 foreach t in array array['push_subscriptions','push_deliveries','push_test_limits','notification_daily_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
-- O token do webhook fica no Vault, nunca nas definições SQL ou no navegador.
revoke all on vault.secrets, vault.decrypted_secrets from public,anon,authenticated;
revoke all on net.http_request_queue, net._http_response from public,anon,authenticated;

create function public.valid_push_endpoint(endpoint text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(length(endpoint) between 20 and 2000 and endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]+[.]push[.]apple[.]com)(:443)?/[^[:space:]#]+$',false)
$$;
create function public.register_push_subscription(p_endpoint text,p_p256dh text,p_auth text,p_user_agent text default null,p_expected_user uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); existing public.push_subscriptions; begin
 if uid is null or uid is distinct from p_expected_user then raise exception 'Faça login para ativar as notificações.'; end if;
 if not public.valid_push_endpoint(p_endpoint) or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$'
  or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Assinatura de aparelho inválida.'; end if;
 if octet_length(decode(translate(p_p256dh,'-_','+/')||'=','base64'))<>65
  or get_byte(decode(translate(p_p256dh,'-_','+/')||'=','base64'),0)<>4
  or octet_length(decode(translate(p_auth,'-_','+/')||'==','base64'))<>16 then raise exception 'Chaves de aparelho inválidas.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into existing from public.push_subscriptions where endpoint=p_endpoint for update;
 if found and existing.user_id<>uid then raise exception 'Desative as notificações neste aparelho e ative novamente com sua conta.'; end if;
 if existing.id is null and (select count(*) from public.push_subscriptions where user_id=uid)>=10 then raise exception 'Limite de aparelhos atingido.'; end if;
 insert into public.push_subscriptions(user_id,endpoint,p256dh,auth,user_agent)
 values(uid,p_endpoint,p_p256dh,p_auth,left(p_user_agent,300))
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth=excluded.auth,user_agent=excluded.user_agent,last_used_at=now()
 where public.push_subscriptions.user_id=uid;
 if not found then raise exception 'Este aparelho já está associado a outra conta.'; end if;
end $$;
create function public.unregister_push_subscription(p_endpoint text) returns void language sql security definer set search_path='' as $$
 delete from public.push_subscriptions where user_id=auth.uid() and endpoint=p_endpoint
$$;
create function public.has_push_subscription(p_endpoint text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.push_subscriptions where user_id=auth.uid() and endpoint=p_endpoint)
$$;
create function public.request_test_push() returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); result uuid; begin
 if uid is null then raise exception 'Faça login para testar.'; end if;
 if not exists(select from public.push_subscriptions where user_id=uid) then raise exception 'Ative as notificações neste aparelho primeiro.'; end if;
 insert into public.push_test_limits(user_id,last_sent_at) values(uid,now())
 on conflict(user_id) do update set last_sent_at=excluded.last_sent_at where public.push_test_limits.last_sent_at<=now()-interval '60 seconds';
 if not found then raise exception 'Aguarde um minuto antes de enviar outro teste.'; end if;
 insert into public.notifications(user_id,type,title,body) values(uid,'push_test','Teste da Residual','As notificações deste aparelho estão funcionando.') returning id into result;
 return result;
end $$;

create function public.request_push_delivery() returns void language plpgsql security definer set search_path='' as $$
declare secret text; begin
 update public.push_deliveries d set status='failed',locked_at=null,lock_token=null from public.notifications n where d.notification_id=n.id and d.status in('pending','sending') and (n.created_at<=now()-interval '24 hours' or (d.attempts>=5 and d.locked_at<now()-interval '2 minutes') or (n.type='finance_due' and (n.metadata->>'on'<>(now() at time zone 'America/Sao_Paulo')::date::text or not public.has_role(n.user_id,'admin') or public.has_role(n.user_id,'client'))));
 if not exists(select from public.push_deliveries where (status='pending' and available_at<=now()) or (status='sending' and locked_at<now()-interval '2 minutes')) then return; end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='residual_push_webhook_secret';
 if secret is null then return; end if;
 perform net.http_post(url:='https://fjqexkzxvcflhvwsdzhc.supabase.co/functions/v1/send-push',
  body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),timeout_milliseconds:=10000);
exception when others then raise warning 'Não foi possível acionar a fila de notificações. O envio será tentado novamente.';
end $$;
create function public.residual_push_on_notification() returns trigger language plpgsql security definer set search_path='' as $$ begin
 insert into public.push_deliveries(notification_id,subscription_id)
 select new.id,s.id from public.push_subscriptions s where s.user_id=new.user_id on conflict do nothing;
 perform public.request_push_delivery();
 return new;
end $$;
create trigger residual_push_on_notification after insert on public.notifications for each row execute function public.residual_push_on_notification();

create function public.claim_push_deliveries() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; begin
 -- A reserva expira se uma instância cair. Cada aparelho tem sua própria tentativa.
 with candidates as (
  select d.id from public.push_deliveries d join public.notifications n on n.id=d.notification_id
  join public.push_subscriptions s on s.id=d.subscription_id and s.user_id=n.user_id
  join auth.users u on u.id=n.user_id
  where ((d.status='pending' and d.available_at<=now()) or (d.status='sending' and d.locked_at<now()-interval '2 minutes'))
   and d.attempts<5 and n.created_at>now()-interval '24 hours' and (u.banned_until is null or u.banned_until<=now())
   and (n.type<>'finance_due' or (public.has_role(n.user_id,'admin') and not public.has_role(n.user_id,'client') and n.metadata->>'on'=(now() at time zone 'America/Sao_Paulo')::date::text))
  order by d.available_at,d.id limit 20 for update of d skip locked
 ), claimed as (
  update public.push_deliveries d set status='sending',attempts=d.attempts+1,locked_at=now(),lock_token=gen_random_uuid()
  from candidates c where d.id=c.id returning d.*
 ) select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'token',d.lock_token,'subscription_id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
  'notification_id',n.id,'user_id',n.user_id,'type',n.type,'task_id',n.task_id,'title',n.title,'body',n.body,'metadata',n.metadata)),'[]'::jsonb)
 into result from claimed d join public.push_subscriptions s on s.id=d.subscription_id join public.notifications n on n.id=d.notification_id;
 return result;
end $$;
create function public.finish_push_delivery(target uuid,claim_token uuid,outcome text,http_status integer default null)
returns void language plpgsql security definer set search_path='' as $$
declare d public.push_deliveries; begin
 select * into d from public.push_deliveries where id=target and status='sending' and lock_token=claim_token for update;
 if not found then return; end if;
 if outcome='gone' then delete from public.push_subscriptions where id=d.subscription_id; return; end if;
 if outcome not in('sent','retry','failed') then raise exception 'Resultado inválido'; end if;
 update public.push_deliveries set status=case when outcome='sent' then 'sent' when outcome='retry' and attempts<5 then 'pending' else 'failed' end,
  delivered_at=case when outcome='sent' then now() else null end,last_status=http_status,
  available_at=now()+make_interval(secs=>30*power(2,attempts)::integer),locked_at=null,lock_token=null where id=target;
 if outcome='sent' then
  update public.push_subscriptions set last_used_at=now() where id=d.subscription_id;
  if not exists(select from public.push_deliveries where notification_id=d.notification_id and status<>'sent') then
   update public.notifications set pushed_at=now() where id=d.notification_id;
  end if;
 end if;
end $$;

create function public.generate_finance_due_notifications() returns integer language plpgsql security definer set search_path='' as $$
declare day date:=(now() at time zone 'America/Sao_Paulo')::date; item record; recipient record; total integer:=0; bucket text; label text; path text; begin
 for item in
  with open_items as (
   select 'payable'::text kind, a.due_on from public.enterprise_finance_accounts a
   where a.kind='payable' and a.deleted_at is null and a.settled_on is null and a.credit_card_id is null and a.amount_cents>0
    and coalesce(a.counterparty,'') not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
   union all
   select 'payable',min(a.due_on) from public.enterprise_finance_accounts a
   where a.kind='payable' and a.deleted_at is null and a.credit_card_id is not null and a.invoice_month is not null
   group by a.credit_card_id,a.invoice_month having sum(case when a.settled_on is null then a.amount_cents else 0 end)>0
   union all
   select 'receivable',r.due_on from public.contract_receipts r where r.paid_on is null and r.amount_cents>0 and r.client_name not in('TESTE · Pátio Alfa','TESTE · Pátio Beta')
  ) select kind,case when due_on<day then 'overdue' when due_on=day then 'today' else 'upcoming' end status,count(*) count
    from open_items where due_on<=day+7 group by 1,2
 loop
  label:=case item.status when 'overdue' then 'Vencidas' when 'today' then 'Vencem hoje' else 'Próximos 7 dias' end;
  path:=case item.kind when 'payable' then '/contas-a-pagar' else '/financeiro-propostas' end || '?status='||item.status;
  for recipient in select distinct ur.user_id from public.user_roles ur join auth.users u on u.id=ur.user_id
    where ur.role='admin' and not public.has_role(ur.user_id,'client') and (u.banned_until is null or u.banned_until<=now())
  loop
   insert into public.notification_daily_events(event_key) values('finance:'||day||':'||recipient.user_id||':'||item.kind||':'||item.status) on conflict do nothing;
   if found then
    insert into public.notifications(user_id,type,title,body,metadata)
    values(recipient.user_id,'finance_due',case item.kind when 'payable' then 'Contas a pagar' else 'Contas a receber' end||' · '||label,
     item.count||' conta(s) para acompanhar. Consulte os detalhes no sistema. Referência: '||to_char(day,'DD/MM/YYYY')||'.',
     jsonb_build_object('kind',item.kind,'status',item.status,'on',day,'path',path));
    total:=total+1;
   end if;
  end loop;
 end loop;
 return total;
end $$;

-- O gerador antigo podia ser chamado anonimamente e repetir avisos no mesmo dia.
create or replace function public.jacoby_generate_document_alerts() returns void language plpgsql security definer set search_path='' as $$
declare doc record; recipient record; day date:=(now() at time zone 'America/Sao_Paulo')::date; begin
 for doc in select d.id,d.title,d.expires_at,c.name client_name from public.client_documents d join public.clients c on c.id=d.client_id
  where d.active and d.expires_at is not null and d.expires_at-day<=d.notify_days_before
   and (d.last_notified_on is null or (d.notify_daily_until_resolved and d.last_notified_on<day))
  for update of d skip locked
 loop
  for recipient in select distinct u.id user_id from auth.users u
   where not public.has_role(u.id,'client') and (u.banned_until is null or u.banned_until<=now()) and
    (public.has_role(u.id,'admin') or exists(select from public.user_permissions up where up.user_id=u.id and 'documents'=any(up.permissions)))
  loop
   insert into public.notification_daily_events(event_key) values('document:'||day||':'||doc.id||':'||recipient.user_id) on conflict do nothing;
   if found then
    insert into public.notifications(user_id,type,title,body,metadata)
    values(recipient.user_id,'document_expiry',case when doc.expires_at<day then 'Documento vencido' else 'Pendência de documento' end,
     doc.title||' — '||doc.client_name||' · Vencimento: '||to_char(doc.expires_at,'DD/MM/YYYY'),jsonb_build_object('path','/documentos'));
   end if;
  end loop;
  update public.client_documents set last_notified_on=day where id=doc.id;
 end loop;
end $$;

-- RPCs administrativas nunca podem ser chamadas com a chave pública do aplicativo.
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature,p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in(
  'valid_push_endpoint','register_push_subscription','unregister_push_subscription','has_push_subscription','request_test_push',
  'request_push_delivery','residual_push_on_notification','claim_push_deliveries','finish_push_delivery','generate_finance_due_notifications','jacoby_generate_document_alerts',
  'notify_task_assignment','notify_task_comment','notify_task_attachment','notify_subtask_assignment','jacoby_notify_task_assignment','jacoby_notify_subtask_assignment','notify_task_collaborator_added')
 loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
  if f.proname in('register_push_subscription','unregister_push_subscription','has_push_subscription','request_test_push') then
   execute format('grant execute on function %s to authenticated',f.signature);
  end if;
 end loop;
end $$;
-- pg_cron deste projeto usa UTC: 11h UTC corresponde a 8h em São Paulo.
select cron.schedule('jacoby-document-alerts','0 11 * * *','select public.jacoby_generate_document_alerts();');
select cron.schedule('residual-finance-due-alerts','0 11 * * *','select public.generate_finance_due_notifications();');
select cron.schedule('residual-push-delivery','* * * * *','select public.request_push_delivery();');
notify pgrst,'reload schema';
commit;
