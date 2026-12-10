-- Executar dentro de transação revertida. Não altera lançamentos ou planilhas originais.
do $$
declare uid uuid; target uuid; version integer; revision integer; rejected boolean;
 settings jsonb:='{"company":"Cliente de teste","address":"Endereço de teste","city":"Município de teste","cetesb":"","classifications":[]}'::jsonb;
 before_entries text; after_entries text; before_source text; after_source text;
begin
 select id into strict uid from auth.users where lower(email)='residual@master.com';
 select id,settings_revision,md5(source_snapshot::text) into strict target,version,before_source from public.advisory_reports order by created_at limit 1;
 select md5(jsonb_agg(to_jsonb(e) order by id)::text) into before_entries from public.advisory_entries e where report_id=target;
 perform set_config('request.jwt.claim.sub',uid::text,true); execute 'set local role authenticated';
 revision:=public.save_advisory_report_settings(target,version,settings);
 if revision<>version+1 then raise exception 'Revisão não incrementada'; end if;
 rejected:=false;begin perform public.save_advisory_report_settings(target,version,settings||'{"company":"Sobrescrita"}');exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Edição concorrente sobrescrita'; end if;
 rejected:=false;begin perform public.save_advisory_report_settings(target,revision,settings||'{"client_id":"outro"}');exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Mass assignment permitido'; end if;
 rejected:=false;begin update public.advisory_reports set report_settings=settings where id=target;exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Update direto permitido'; end if;
 execute 'reset role';
 if not exists(select from public.advisory_settings_history h where h.report_id=target and h.actor=uid and h.after_data=settings) then raise exception 'Auditoria ausente'; end if;
 select md5(jsonb_agg(to_jsonb(e) order by id)::text) into after_entries from public.advisory_entries e where report_id=target;
 select md5(source_snapshot::text) into after_source from public.advisory_reports where id=target;
 if before_entries is distinct from after_entries or before_source is distinct from after_source then raise exception 'A fonte foi alterada';end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);execute 'set local role authenticated';
 rejected:=false;begin perform public.save_advisory_report_settings(target,revision,settings);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Gravação sem permissão';end if;
 if exists(select from public.advisory_settings_history) then raise exception 'Histórico exposto sem permissão';end if;
 execute 'reset role';execute 'set local role anon';
 rejected:=false;begin perform public.save_advisory_report_settings(target,revision,settings);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Gravação anônima';end if;
 execute 'reset role';
end $$;
select 'Modelos de assessoria: permissões, conflito, auditoria e preservação da fonte OK (rollback)' as result;
