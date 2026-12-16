-- Executar em PostgreSQL isolado, com o schema da migration instalado.
-- Todos os dados de teste são revertidos; nenhum push é enviado.
begin;
insert into auth.users(id,email) values
 ('11111111-1111-4111-8111-111111111111','maintenance-admin@example.invalid'),
 ('22222222-2222-4222-8222-222222222222','maintenance-docs@example.invalid'),
 ('33333333-3333-4333-8333-333333333333','maintenance-outsider@example.invalid'),
 ('44444444-4444-4444-8444-444444444444','maintenance-client@example.invalid'),
 ('55555555-5555-4555-8555-555555555555','maintenance-yard@example.invalid');
insert into public.user_roles(user_id,role) values ('11111111-1111-4111-8111-111111111111','admin'),('44444444-4444-4444-8444-444444444444','client'),('44444444-4444-4444-8444-444444444444','admin');
insert into public.user_permissions(user_id,permissions) values('22222222-2222-4222-8222-222222222222',array['documents']),('55555555-5555-4555-8555-555555555555',array['dumpsters']);
insert into public.company_equipment(id,name) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Caminhão TESTE');
insert into public.dumpsters(id,code) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','TESTE');

set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
insert into public.equipment_maintenance_plans(id,equipment_id,name,interval_days,interval_km,last_done_on,last_done_km)
values('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Óleo TESTE',30,1000,(now() at time zone 'America/Sao_Paulo')::date-1,0);
do $$ begin
 assert (select status='needs_reading' from public.equipment_maintenance_status where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),'Sem leitura não pode ficar em dia';
 perform public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',0,0);
 assert (select status='ok' from public.equipment_maintenance_status where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),'Zero é leitura válida';
 perform public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',500,null);
 assert (select status='due_soon' from public.equipment_maintenance_status where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),'Antecedência inclusiva em km';
 begin perform public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',499,null);raise exception 'TEST FAILED: leitura diminuiu';exception when raise_exception then if SQLERRM like 'TEST FAILED%' then raise;end if;end;
 perform public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1000,null);
 assert (select status='overdue' from public.equipment_maintenance_status where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),'Km vence antes da data';
 begin insert into public.equipment_maintenance_plans(dumpster_id,name) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Não autorizado');raise exception 'TEST FAILED: docs escreveu caçamba';exception when insufficient_privilege then null;end;
 begin perform public.generate_equipment_maintenance_notifications();raise exception 'TEST FAILED: navegador gerou push';exception when insufficient_privilege then null;end;
end $$;

reset role;
select public.generate_equipment_maintenance_notifications();
select public.generate_equipment_maintenance_notifications();
do $$begin
 assert (select count(*)=2 from public.notifications where type='equipment_maintenance'),'Um aviso por usuário autorizado, sem duplicar';
 assert not exists(select from public.notifications where user_id in('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555')),'Sem avisos para clientes ou sem permissão';
 assert public.maintenance_push_is_current('22222222-2222-4222-8222-222222222222',(select metadata from public.notifications where user_id='22222222-2222-4222-8222-222222222222')),'Aviso atual é válido';
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$begin
 assert (select count(*)=0 from public.equipment_maintenance_status),'RLS na view';
 assert (select count(*)=0 from public.equipment_usage),'RLS nas leituras';
 begin perform public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1200,null);raise exception 'TEST FAILED: outsider mudou km';exception when insufficient_privilege then null;end;
 begin perform public.complete_equipment_maintenance('cccccccc-cccc-4ccc-8ccc-cccccccccccc',gen_random_uuid(),now(),current_date);raise exception 'TEST FAILED: outsider registrou serviço';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
do $$begin assert (select count(*)=0 from public.equipment_maintenance_status),'Cliente mesmo com admin não acessa';end $$;

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare p public.equipment_maintenance_plans; op uuid:='dddddddd-dddd-4ddd-8ddd-dddddddddddd'; result uuid; begin
 select * into p from public.equipment_maintenance_plans where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 begin perform public.complete_equipment_maintenance(p.id,op,p.updated_at-interval '1 second',current_date,1000);raise exception 'TEST FAILED: versão antiga aceita';exception when raise_exception then if SQLERRM like 'TEST FAILED%' then raise;end if;end;
 begin perform public.complete_equipment_maintenance(p.id,op,p.updated_at,(now() at time zone 'America/Sao_Paulo')::date+1,1000);raise exception 'TEST FAILED: data futura aceita';exception when raise_exception then if SQLERRM like 'TEST FAILED%' then raise;end if;end;
 begin perform public.complete_equipment_maintenance(p.id,op,p.updated_at,current_date,null);raise exception 'TEST FAILED: omitiu km obrigatório';exception when raise_exception then if SQLERRM like 'TEST FAILED%' then raise;end if;end;
 result:=public.complete_equipment_maintenance(p.id,op,p.updated_at,(now() at time zone 'America/Sao_Paulo')::date,1000,null,'Oficina TESTE',250.45,'Óleo e filtro');
 assert result=op,'Serviço criado';
 result:=public.complete_equipment_maintenance(p.id,op,p.updated_at,(now() at time zone 'America/Sao_Paulo')::date,1000,null,'Oficina TESTE',250.45,'Óleo e filtro');
 assert (select count(*)=1 from public.equipment_maintenance_records where plan_id=p.id),'Reenvio não duplica';
 assert (select due_km=2000 and status='ok' from public.equipment_maintenance_status where id=p.id),'Recálculo atômico';
 begin update public.equipment_maintenance_plans set last_done_km=2000 where id=p.id;raise exception 'TEST FAILED: alteração da base com histórico';exception when raise_exception then if SQLERRM like 'TEST FAILED%' then raise;end if;end;
 begin delete from public.equipment_maintenance_records where id=op;raise exception 'TEST FAILED: apagou histórico';exception when insufficient_privilege then null;end;
 update public.equipment_maintenance_plans set name='Óleo renomeado',interval_km=2000 where id=p.id;
 assert (select service_name='Óleo TESTE' and (plan_snapshot->>'interval_km')::numeric=1000 from public.equipment_maintenance_records where id=op),'Snapshot histórico preservado';
 insert into storage.objects(bucket_id,name,owner_id) values('equipment-maintenance',p.id||'/'||op||'/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.pdf',auth.uid()::text);
 insert into public.equipment_maintenance_files(record_id,file_name,storage_path) values(op,'Nota TESTE.pdf',p.id||'/'||op||'/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.pdf');
 assert (select count(*)=1 from public.equipment_maintenance_files),'Anexo privado vinculado';
 delete from storage.objects where bucket_id='equipment-maintenance';
 assert (select count(*)=1 from storage.objects where bucket_id='equipment-maintenance'),'Documento vinculado não pode ser apagado';
 begin insert into public.equipment_maintenance_files(record_id,file_name,storage_path) values(op,'Inexistente.pdf',p.id||'/'||op||'/ffffffff-ffff-4fff-8fff-ffffffffffff.pdf');raise exception 'TEST FAILED: arquivo inexistente vinculado';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$begin
 assert not public.maintenance_push_is_current('22222222-2222-4222-8222-222222222222',(select metadata from public.notifications where user_id='22222222-2222-4222-8222-222222222222')),'Aviso antigo não envia após manutenção';
 begin delete from public.company_equipment where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';raise exception 'TEST FAILED: perdeu histórico ao excluir equipamento';exception when foreign_key_violation then null;end;
end $$;

-- Vencimento por horas, dias e ausência de base têm comportamento independente.
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
insert into public.equipment_maintenance_plans(id,equipment_id,name,interval_hours,last_done_hours)
 values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Bomba',100,0);
select public.record_equipment_usage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',null,100);
do $$begin assert (select status='overdue' from public.equipment_maintenance_status where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),'Horas atingidas vencem';end $$;
update public.equipment_maintenance_plans set active=false where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
do $$begin assert (select status='paused' from public.equipment_maintenance_status where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),'Pausar não apaga';end $$;
insert into public.equipment_maintenance_plans(equipment_id,name,interval_days) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Sem referência',30);
do $$begin assert (select status='unconfigured' from public.equipment_maintenance_status where name='Sem referência'),'Sem base não fica verde';end $$;
reset role;
update public.equipment_usage set km_updated_at=now()-interval '31 days' where equipment_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
do $$begin assert (select status='needs_reading' from public.equipment_maintenance_status where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),'Leitura velha não fica em dia';end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
insert into public.equipment_maintenance_plans(id,dumpster_id,name,interval_days,last_done_on)
 values('ffffffff-ffff-4fff-8fff-ffffffffffff','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Estrutura',30,(now() at time zone 'America/Sao_Paulo')::date-30);
do $$begin
 assert (select status='overdue' from public.equipment_maintenance_status where id='ffffffff-ffff-4fff-8fff-ffffffffffff'),'Data de hoje já pede execução';
 assert (select count(*)=1 from public.equipment_maintenance_status),'Pátio não acessa preventivo de veículos';
 assert (select count(*)=0 from public.equipment_maintenance_records),'Pátio não lê histórico de veículos';
 assert (select count(*)=0 from storage.objects where bucket_id='equipment-maintenance'),'Pátio não acessa anexos de veículos';
 begin update public.equipment_maintenance_plans set interval_km=50 where id='ffffffff-ffff-4fff-8fff-ffffffffffff';raise exception 'TEST FAILED: caçamba por km';exception when check_violation then null;end;
end $$;
reset role;
update public.dumpsters set status='baixada' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
do $$begin assert (select status='paused' from public.equipment_maintenance_status where id='ffffffff-ffff-4fff-8fff-ffffffffffff'),'Equipamento baixado pausa avisos';end $$;
set local role anon;
do $$begin
 begin perform * from public.equipment_maintenance_status;raise exception 'TEST FAILED: anon consultou preventivo';exception when insufficient_privilege then null;end;
 begin perform public.complete_equipment_maintenance(null,null,null,null);raise exception 'TEST FAILED: anon registrou serviço';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
