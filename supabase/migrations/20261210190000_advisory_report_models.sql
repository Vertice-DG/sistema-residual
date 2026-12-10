begin;
alter table public.advisory_reports add column report_settings jsonb not null default '{}',
 add column settings_revision integer not null default 0,
 add constraint advisory_report_settings_object check(jsonb_typeof(report_settings)='object');
create table public.advisory_settings_history(
 id bigint generated always as identity primary key,
 report_id uuid not null references public.advisory_reports(id) on delete restrict,
 actor uuid references auth.users(id), before_data jsonb not null, after_data jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.advisory_settings_history enable row level security;
revoke all on public.advisory_settings_history from public,anon,authenticated;
grant select on public.advisory_settings_history to authenticated;
grant all on public.advisory_settings_history to service_role;
grant usage,select on sequence public.advisory_settings_history_id_seq to service_role;
create policy advisory_settings_read on public.advisory_settings_history for select to authenticated using(public.can_access_advisory());
create function public.save_advisory_report_settings(target uuid, expected_revision integer, settings jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare previous public.advisory_reports; item jsonb; field text; value jsonb;
 fields text[]:=array['key','description','waste_code','waste_class','physical_state','destination_code','packaging','treatment'];
begin
 if not public.can_access_advisory() then raise insufficient_privilege; end if;
 if target is null or expected_revision is null then raise exception 'Relatório inválido.'; end if;
 if settings is null or jsonb_typeof(settings)<>'object' or octet_length(settings::text)>500000
  or not settings ?& array['company','address','city','cetesb','classifications']
  or settings-array['company','address','city','cetesb','classifications']<>'{}'::jsonb then raise exception 'Configuração inválida.'; end if;
 foreach field in array array['company','address','city','cetesb'] loop
  if jsonb_typeof(settings->field) is distinct from 'string' or length(settings->>field)>2500 then raise exception 'Campo inválido: %',field; end if;
 end loop;
 if jsonb_typeof(settings->'classifications') is distinct from 'array' or jsonb_array_length(settings->'classifications')>500 then raise exception 'Classificações inválidas.'; end if;
 for item in select * from jsonb_array_elements(settings->'classifications') loop
  if jsonb_typeof(item)<>'object' or not item ?& fields or item-fields<>'{}'::jsonb then raise exception 'Classificação inválida.'; end if;
  for field,value in select * from jsonb_each(item) loop
   if jsonb_typeof(value)<>'string' or length(value::text)>2500 then raise exception 'Campo da classificação inválido.'; end if;
  end loop;
  if nullif(trim(item->>'key'),'') is null or item->>'treatment' not in('', 'Rerrefino','Reutilização','Coprocessamento/incineração','Aterro classe I','Aterro classe II','Tratamento','Reciclagem','Reprocessamento','Descontaminação') then raise exception 'Destinação inválida.'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(settings->'classifications') c group by c->>'key' having count(*)>1) then raise exception 'Classificação duplicada.'; end if;
 select * into previous from public.advisory_reports where id=target for update;
 if not found then raise exception 'Assessoria não encontrada.'; end if;
 if previous.settings_revision<>expected_revision then raise exception 'Os dados foram alterados em outra tela. Atualize antes de salvar.'; end if;
 if previous.report_settings=settings then return previous.settings_revision; end if;
 insert into public.advisory_settings_history(report_id,actor,before_data,after_data) values(target,auth.uid(),previous.report_settings,settings);
 update public.advisory_reports set report_settings=settings,settings_revision=settings_revision+1 where id=target;
 return previous.settings_revision+1;
end $$;
revoke all on function public.save_advisory_report_settings(uuid,integer,jsonb) from public,anon;
grant execute on function public.save_advisory_report_settings(uuid,integer,jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
