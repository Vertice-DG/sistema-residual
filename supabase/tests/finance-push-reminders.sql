-- Isolado: inclusive fixtures, alterações de vencimento e chamadas pg_net são revertidas.
begin;
do $$
declare
 day date:=(now() at time zone 'America/Sao_Paulo')::date;
 uid uuid; proposal uuid; today_bill uuid; late_bill uuid; soon_bill uuid; receipt uuid:=gen_random_uuid();
 notice_id uuid; delivery_id uuid; previous_token uuid; jobs jsonb; notices bigint; generated integer; rejected boolean;
begin
 select id into strict uid from auth.users where lower(email)='residual@master.com';
 select id into strict proposal from public.proposals order by created_at limit 1;
 -- Nenhum registro real é pago ou removido. Vencimentos mudam só nesta transação.
 update public.enterprise_finance_accounts set due_on=day+3650 where kind='payable';
 update public.contract_receipts set due_on=day+3650;
 delete from public.notifications where type='finance_due';
 update public.push_deliveries set status='failed',locked_at=null,lock_token=null;
 if public.generate_finance_due_reminders()<>0 then raise exception 'Sem pendências não deve haver lembretes'; end if;

 insert into public.enterprise_finance_accounts(kind,description,amount_cents,due_on)
 values('payable','Fixture vencida revertida',100,day-1) returning id into late_bill;
 insert into public.enterprise_finance_accounts(kind,description,amount_cents,due_on)
 values('payable','Fixture de hoje revertida',100,day) returning id into today_bill;
 insert into public.enterprise_finance_accounts(kind,description,amount_cents,due_on)
 values('payable','Fixture próxima revertida',100,day+7) returning id into soon_bill;
 insert into public.enterprise_finance_accounts(kind,description,counterparty,amount_cents,due_on)
 values('payable','Fixture demo excluída','TESTE · Pátio Alfa',100,day);
 insert into public.contract_receipts(id,proposal_id,client_name,contract_number,service_on,due_on,amount_cents,lines,terms,method)
 values(receipt,proposal,'Fixture revertida','TEST-ROLLBACK',day,day,100,'[{"description":"Fixture"}]','Teste','Boleto');
 if (select item_count from public.finance_due_buckets() where kind='payable' and status='today')<>1 then
  raise exception 'Contagem de reais/testes incorreta';
 end if;
 generated:=public.generate_finance_due_reminders();
 if generated<1 then raise exception 'Lembretes não gerados'; end if;
 select count(*) into notices from public.notifications where type='finance_due';
 if exists(select from public.notifications where type='finance_due' and metadata->>'status'='upcoming') then
  raise exception 'Próximos 7 dias não devem repetir a cada 20 minutos';
 end if;
 if public.generate_finance_due_reminders()<>0 or public.generate_finance_due_notifications()<1 then
  raise exception 'Deduplicação ou resumo diário falhou';
 end if;
 if public.generate_finance_due_notifications()<>0 then raise exception 'Resumo diário duplicado'; end if;
 if not exists(select from public.notifications where type='finance_due' and metadata->>'kind'='receivable' and metadata->>'status'='today') then
  raise exception 'Contas a receber não geraram lembrete';
 end if;
 select id into strict notice_id from public.notifications where type='finance_due' and user_id=uid and metadata->>'kind'='payable' and metadata->>'status'='today';
 select id into strict delivery_id from public.push_deliveries where notification_id=notice_id limit 1;
 jobs:=public.claim_push_deliveries();
 select (x->>'token')::uuid into strict previous_token from jsonb_array_elements(jobs) x where x->>'id'=delivery_id::text;
 if exists(select from jsonb_array_elements(public.claim_push_deliveries()) x where x->>'id'=delivery_id::text) then
  raise exception 'Reserva duplicada';
 end if;
 perform public.finish_push_delivery(delivery_id,previous_token,'sent',201);
 if public.generate_finance_due_reminders()<>0 then raise exception 'Reenvio duplicado na mesma janela'; end if;

 -- Simula uma janela anterior mantendo o mesmo registro do sino e da fila.
 update public.notifications set metadata=jsonb_set(metadata,'{reminder_window}',to_jsonb((floor(extract(epoch from now())/1200)::bigint-1)::text)) where id=notice_id;
 if public.generate_finance_due_reminders()<>1 then raise exception 'Nova janela não reabriu o envio'; end if;
 if not exists(select from public.push_deliveries where id=delivery_id and status='pending' and attempts=0 and lock_token is null) then
  raise exception 'Fila não reutilizada';
 end if;
 perform public.finish_push_delivery(delivery_id,previous_token,'sent',201);
 if not exists(select from public.push_deliveries where id=delivery_id and status='pending') then
  raise exception 'Confirmação antiga alterou a nova janela';
 end if;
 if (select count(*) from public.notifications where type='finance_due' and metadata->>'status'<>'upcoming')<>notices then
  raise exception 'Sino acumulou cópias de lembretes';
 end if;

 update public.enterprise_finance_accounts set settled_on=day where id in(today_bill,late_bill,soon_bill);
 update public.contract_receipts set paid_on=day where id=receipt;
 if public.generate_finance_due_reminders()<>0 then raise exception 'Contas baixadas geraram lembretes'; end if;
 if exists(select from public.push_deliveries d join public.notifications n on n.id=d.notification_id where n.type='finance_due' and d.status in('pending','sending')) then
  raise exception 'Envios de contas baixadas não cancelados';
 end if;
 if exists(select from jsonb_array_elements(public.claim_push_deliveries()) x where x->>'type'='finance_due') then
  raise exception 'Retry enviaria conta baixada';
 end if;
 if public.finance_push_is_current(jsonb_build_object('kind','payable','status','today','on',day-1)) then
  raise exception 'Aviso de ontem válido';
 end if;
 if exists(select from public.notifications where type='finance_due' and (body like '%R$%' or not public.has_role(user_id,'admin') or public.has_role(user_id,'client'))) then
  raise exception 'Exposição de valores ou destinatário indevido';
 end if;
 execute 'set local role authenticated';
 rejected:=false; begin perform public.generate_finance_due_reminders(); exception when insufficient_privilege then rejected:=true; end;
 if not rejected then raise exception 'Usuário pode disparar lembretes para todos'; end if;
 execute 'reset role';
 execute 'set local role anon';
 rejected:=false; begin perform public.finance_due_buckets(); exception when insufficient_privilege then rejected:=true; end;
 if not rejected then raise exception 'Dados financeiros expostos anonimamente'; end if;
 execute 'reset role';
 if not exists(select from cron.job where jobname='residual-finance-due-reminders' and schedule='*/20 * * * *' and active) then raise exception 'Cron de 20 minutos ausente'; end if;
 if not exists(select from cron.job where jobname='residual-finance-due-alerts' and schedule='0 11 * * *' and active) then raise exception 'Resumo das 8h alterado'; end if;
end $$;
select 'Financeiro: janelas de 20 minutos, deduplicação, baixa, retry, permissões e resumo diário OK (rollback)' as result;
rollback;
