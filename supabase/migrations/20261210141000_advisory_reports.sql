begin;
create function public.can_access_advisory() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client') and public.has_app_permission('advisory')
$$;
create table public.advisory_reports(
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id) on delete restrict,
 year integer not null check(year between 2000 and 2100), source_name text, source_sha256 text, source_size integer,
 original_path text unique, source_snapshot jsonb, catalog jsonb not null default '[]',
 created_by uuid references auth.users(id), created_at timestamptz not null default now(),
 unique(client_id,year), check(source_snapshot is null or jsonb_typeof(source_snapshot)='object'), check(jsonb_typeof(catalog)='array')
);
create table public.advisory_entries(
 id uuid primary key default gen_random_uuid(), report_id uuid not null references public.advisory_reports(id) on delete restrict,
 month integer not null check(month between 1 and 12), position integer not null,
 fields jsonb not null check(jsonb_typeof(fields)='object'), catalog_key text,
 source_sheet text, source_row integer, imported_fields jsonb,
 revision integer not null default 1, deleted_at timestamptz,
 created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(report_id,source_sheet,source_row)
);
create index advisory_entries_report_month on public.advisory_entries(report_id,month,position);
create table public.advisory_entry_history(
 id bigint generated always as identity primary key, entry_id uuid not null references public.advisory_entries(id) on delete restrict,
 report_id uuid not null references public.advisory_reports(id) on delete restrict,
 actor uuid references auth.users(id), action text not null, before_data jsonb, after_data jsonb,
 created_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['advisory_reports','advisory_entries','advisory_entry_history'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('create policy advisory_read on public.%I for select to authenticated using(public.can_access_advisory())',t);
 end loop;
end $$;
grant usage,select on sequence public.advisory_entry_history_id_seq to service_role;

create view public.advisory_report_list with(security_barrier=true) as
 select r.id,r.client_id,coalesce(nullif(c.legal_name,''),c.name) client_name,r.year,r.source_name,r.source_sha256,r.source_size,r.created_at,
 (select count(*) from public.advisory_entries e where e.report_id=r.id and e.deleted_at is null) entry_count,
 (select count(distinct e.month) from public.advisory_entries e where e.report_id=r.id and e.deleted_at is null) months_count
 from public.advisory_reports r join public.clients c on c.id=r.client_id where public.can_access_advisory();
revoke all on public.advisory_report_list from public,anon,authenticated;
grant select on public.advisory_report_list to authenticated;

create function public.advisory_customers() returns table(id uuid,name text) language sql stable security definer set search_path='' as $$
 select c.id,coalesce(nullif(c.legal_name,''),c.name) from public.clients c where public.can_access_advisory() and c.is_active order by 2,c.id
$$;
create function public.create_advisory_report(customer uuid,report_year integer) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; begin
 if not public.can_access_advisory() then raise insufficient_privilege; end if;
 if report_year is null or report_year not between 2000 and 2100 or not exists(select from public.clients where id=customer and is_active) then raise exception 'Confira o cliente e o ano.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(customer::text||':'||report_year,0));
 select id into result from public.advisory_reports where client_id=customer and year=report_year;
 if result is null then insert into public.advisory_reports(client_id,year,created_by) values(customer,report_year,auth.uid()) returning id into result; end if;
 return result;
end $$;
create function public.save_advisory_entry(report uuid,target uuid,expected_revision integer,entry_month integer,entry_fields jsonb,category text default null)
returns public.advisory_entries language plpgsql security definer set search_path='' as $$
declare previous public.advisory_entries; result public.advisory_entries; next_position integer; k text; v jsonb;
 allowed text[]:=array['date','cadri','cadri_expiry','generator','mtr','certificate','residue','destination','weight','unit','annual_total','annual_limit','balance'];
begin
 if not public.can_access_advisory() then raise insufficient_privilege; end if;
 if target is null or expected_revision is null or entry_month is null or entry_month not between 1 and 12 then raise exception 'Lançamento inválido.'; end if;
 perform 1 from public.advisory_reports where id=report for update;
 if not found then raise exception 'Assessoria não encontrada.'; end if;
 if entry_fields is null or jsonb_typeof(entry_fields)<>'object' or octet_length(entry_fields::text)>16000 or not entry_fields ?& allowed or entry_fields-allowed<>'{}'::jsonb then raise exception 'Campos inválidos.'; end if;
 for k,v in select * from jsonb_each(entry_fields) loop
  if jsonb_typeof(v) not in('string','number','null') or length(v::text)>2500 then raise exception 'Valor inválido no campo %.',k; end if;
 end loop;
 foreach k in array array['date','generator','residue','destination'] loop
  if nullif(trim(entry_fields->>k),'') is null then raise exception 'Preencha data, gerador, resíduo e destino.'; end if;
 end loop;
 if jsonb_typeof(entry_fields->'weight') is distinct from 'number' or (entry_fields->>'weight')::numeric<0 then raise exception 'Informe um peso válido, inclusive zero quando não houver retirada.'; end if;
 if category is not null and not exists(select from public.advisory_reports r,jsonb_array_elements(r.catalog) c where r.id=report and c->>'id'=category) then raise exception 'Tipo de resíduo inválido.'; end if;
 select * into previous from public.advisory_entries where id=target for update;
 if found then
  if previous.report_id<>report or previous.deleted_at is not null then raise exception 'Lançamento indisponível.'; end if;
  if expected_revision=0 and previous.created_by=auth.uid() and previous.fields=entry_fields and previous.month=entry_month and previous.catalog_key is not distinct from category then return previous; end if;
  if previous.revision<>expected_revision then raise exception 'Este lançamento foi alterado em outra tela. Reabra para conferir a versão atual.'; end if;
  update public.advisory_entries set fields=entry_fields,month=entry_month,catalog_key=category,revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=target returning * into result;
 else
  if expected_revision<>0 then raise exception 'Lançamento não encontrado.'; end if;
  if nullif(trim(entry_fields->>'unit'),'') is null then raise exception 'Informe a unidade do peso.'; end if;
  select coalesce(max(position),0)+1 into next_position from public.advisory_entries where report_id=report and month=entry_month;
  insert into public.advisory_entries(id,report_id,month,position,fields,catalog_key,created_by,updated_by)
  values(target,report,entry_month,next_position,entry_fields,category,auth.uid(),auth.uid()) returning * into result;
 end if;
 return result;
end $$;
create function public.set_advisory_entry_deleted(target uuid,expected_revision integer,deleted boolean) returns void language plpgsql security definer set search_path='' as $$
declare previous public.advisory_entries; begin
 if not public.can_access_advisory() then raise insufficient_privilege; end if;
 select * into previous from public.advisory_entries where id=target for update;
 if not found or previous.revision is distinct from expected_revision or deleted is null then raise exception 'O lançamento mudou. Atualize a tela antes de continuar.'; end if;
 update public.advisory_entries set deleted_at=case when deleted then now() else null end,revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=target;
end $$;
create function public.audit_advisory_entry() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.advisory_entry_history(entry_id,report_id,actor,action,before_data,after_data)
 values(new.id,new.report_id,auth.uid(),case when tg_op='INSERT' then 'created' when new.deleted_at is not null and old.deleted_at is null then 'deleted' when new.deleted_at is null and old.deleted_at is not null then 'restored' else 'updated' end,
 case when tg_op='UPDATE' then jsonb_build_object('month',old.month,'fields',old.fields,'revision',old.revision,'deleted_at',old.deleted_at) else null end,
 jsonb_build_object('month',new.month,'fields',new.fields,'revision',new.revision,'deleted_at',new.deleted_at));
 return new;
end $$;
create trigger advisory_entry_audit after insert or update on public.advisory_entries for each row execute function public.audit_advisory_entry();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('advisory-archives','advisory-archives',false,10485760,array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
 on conflict(id) do nothing;
create policy advisory_archive_read on storage.objects for select to authenticated using(
 bucket_id='advisory-archives' and public.can_access_advisory() and exists(select from public.advisory_reports r where r.original_path=name)
);
revoke all on function public.can_access_advisory(),public.advisory_customers(),public.create_advisory_report(uuid,integer),public.save_advisory_entry(uuid,uuid,integer,integer,jsonb,text),public.set_advisory_entry_deleted(uuid,integer,boolean),public.audit_advisory_entry() from public,anon,authenticated;
grant execute on function public.can_access_advisory(),public.advisory_customers(),public.create_advisory_report(uuid,integer),public.save_advisory_entry(uuid,uuid,integer,integer,jsonb,text),public.set_advisory_entry_deleted(uuid,integer,boolean) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
