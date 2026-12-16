begin;

-- Planos pertencem a uma unidade física, nunca ao catálogo de tipos.
create table public.equipment_usage (
 equipment_id uuid primary key references public.company_equipment(id) on delete restrict,
 odometer_km numeric(12,1) check(odometer_km >= 0),
 operating_hours numeric(12,1) check(operating_hours >= 0),
 km_updated_at timestamptz,
 hours_updated_at timestamptz,
 updated_by uuid references auth.users(id) on delete set null
);
create table public.equipment_maintenance_plans (
 id uuid primary key default gen_random_uuid(),
 equipment_id uuid references public.company_equipment(id) on delete restrict,
 dumpster_id uuid references public.dumpsters(id) on delete restrict,
 name text not null check(length(btrim(name)) between 1 and 180),
 instructions text not null default '' check(length(instructions) <= 6000),
 interval_days integer check(interval_days between 1 and 36500),
 interval_km numeric(12,1) check(interval_km > 0),
 interval_hours numeric(12,1) check(interval_hours > 0),
 last_done_on date,
 last_done_km numeric(12,1) check(last_done_km >= 0),
 last_done_hours numeric(12,1) check(last_done_hours >= 0),
 notify_days integer not null default 7 check(notify_days between 0 and 365),
 notify_km numeric(12,1) not null default 500 check(notify_km >= 0),
 notify_hours numeric(12,1) not null default 25 check(notify_hours >= 0),
 active boolean not null default true,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(num_nonnulls(equipment_id,dumpster_id)=1),
 check(dumpster_id is null or (interval_km is null and interval_hours is null and last_done_km is null and last_done_hours is null)),
 check(interval_km::text is distinct from 'NaN' and interval_hours::text is distinct from 'NaN' and last_done_km::text is distinct from 'NaN' and last_done_hours::text is distinct from 'NaN' and notify_km::text<>'NaN' and notify_hours::text<>'NaN')
);
create index maintenance_equipment_idx on public.equipment_maintenance_plans(equipment_id);
create index maintenance_dumpster_idx on public.equipment_maintenance_plans(dumpster_id);

create table public.equipment_maintenance_records (
 id uuid primary key,
 plan_id uuid not null references public.equipment_maintenance_plans(id) on delete restrict,
 service_name text not null,
 performed_on date not null,
 odometer_km numeric(12,1) check(odometer_km >= 0),
 operating_hours numeric(12,1) check(operating_hours >= 0),
 provider text not null default '' check(length(provider) <= 300),
 cost numeric(12,2) check(cost >= 0),
 notes text not null default '' check(length(notes) <= 6000),
 plan_snapshot jsonb not null,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index maintenance_records_plan_idx on public.equipment_maintenance_records(plan_id,performed_on desc);
create table public.equipment_maintenance_files (
 id uuid primary key default gen_random_uuid(),
 record_id uuid not null references public.equipment_maintenance_records(id) on delete restrict,
 file_name text not null check(length(file_name) between 1 and 255),
 storage_path text not null unique,
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now()
);
create index maintenance_files_record_idx on public.equipment_maintenance_files(record_id);

create function public.can_manage_maintenance(equipment uuid, dumpster uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.has_role(auth.uid(),'client') and
  ((equipment is not null and dumpster is null and public.has_app_permission('documents')) or
   (dumpster is not null and equipment is null and public.has_app_permission('dumpsters')))
$$;
create function public.can_access_maintenance_plan(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select public.can_manage_maintenance(p.equipment_id,p.dumpster_id)
 from public.equipment_maintenance_plans p where p.id=target),false)
$$;
create function public.can_access_maintenance_record(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select public.can_access_maintenance_plan(r.plan_id)
 from public.equipment_maintenance_records r where r.id=target),false)
$$;
create function public.can_access_maintenance_file(path text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare rid uuid; pid uuid;
begin
 if path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp|heic|heif)$' then return false;end if;
 begin pid:=split_part(path,'/',1)::uuid;rid:=split_part(path,'/',2)::uuid;
 exception when invalid_text_representation then return false;end;
 return exists(select from public.equipment_maintenance_records r where r.id=rid and r.plan_id=pid)
  and public.can_access_maintenance_plan(pid);
end $$;

alter table public.equipment_usage enable row level security;
alter table public.equipment_maintenance_plans enable row level security;
alter table public.equipment_maintenance_records enable row level security;
alter table public.equipment_maintenance_files enable row level security;
revoke all on public.equipment_usage,public.equipment_maintenance_plans,public.equipment_maintenance_records,public.equipment_maintenance_files from public,anon,authenticated;
grant select on public.equipment_usage,public.equipment_maintenance_plans,public.equipment_maintenance_records,public.equipment_maintenance_files to authenticated;
grant insert on public.equipment_maintenance_plans,public.equipment_maintenance_files to authenticated;
grant update(name,instructions,interval_days,interval_km,interval_hours,last_done_on,last_done_km,last_done_hours,notify_days,notify_km,notify_hours,active) on public.equipment_maintenance_plans to authenticated;
grant all on public.equipment_usage,public.equipment_maintenance_plans,public.equipment_maintenance_records,public.equipment_maintenance_files to service_role;
create policy maintenance_usage_read on public.equipment_usage for select to authenticated using(public.can_manage_maintenance(equipment_id,null));
create policy maintenance_plan_read on public.equipment_maintenance_plans for select to authenticated using(public.can_manage_maintenance(equipment_id,dumpster_id));
create policy maintenance_plan_insert on public.equipment_maintenance_plans for insert to authenticated with check(public.can_manage_maintenance(equipment_id,dumpster_id) and created_by=auth.uid());
create policy maintenance_plan_update on public.equipment_maintenance_plans for update to authenticated using(public.can_manage_maintenance(equipment_id,dumpster_id)) with check(public.can_manage_maintenance(equipment_id,dumpster_id));
create policy maintenance_record_read on public.equipment_maintenance_records for select to authenticated using(public.can_access_maintenance_plan(plan_id));
create policy maintenance_file_read on public.equipment_maintenance_files for select to authenticated using(public.can_access_maintenance_record(record_id));
create policy maintenance_file_insert on public.equipment_maintenance_files for insert to authenticated with check(
 created_by=auth.uid() and public.can_access_maintenance_record(record_id) and
 split_part(storage_path,'/',2)=record_id::text and public.can_access_maintenance_file(storage_path)
 and exists(select from storage.objects o where o.bucket_id='equipment-maintenance' and o.name=storage_path)
);

create function public.guard_maintenance_plan() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' and current_user='authenticated' then new.created_at:=now();new.created_by:=auth.uid();end if;
 if new.last_done_on > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A última manutenção não pode estar no futuro.';end if;
 if tg_op='UPDATE' then
  if new.equipment_id is distinct from old.equipment_id or new.dumpster_id is distinct from old.dumpster_id then raise exception 'O equipamento do plano não pode ser alterado.';end if;
  -- A base de um plano com serviços só pode mudar pelo registro atômico de manutenção.
  if current_user='authenticated' and exists(select from public.equipment_maintenance_records where plan_id=old.id)
   and (new.last_done_on is distinct from old.last_done_on or new.last_done_km is distinct from old.last_done_km or new.last_done_hours is distinct from old.last_done_hours)
  then raise exception 'Registre uma manutenção para atualizar a última execução.';end if;
 end if;
 new.updated_at:=clock_timestamp();return new;
end $$;
create trigger guard_maintenance_plan before insert or update on public.equipment_maintenance_plans for each row execute function public.guard_maintenance_plan();

create function public.record_equipment_usage(target uuid, km numeric default null, hours numeric default null) returns void
language plpgsql security definer set search_path='' as $$
declare previous public.equipment_usage;
begin
 if not public.can_manage_maintenance(target,null) then raise insufficient_privilege;end if;
 if (km is null and hours is null) or km<0 or hours<0 or km::text in('NaN','Infinity','-Infinity') or hours::text in('NaN','Infinity','-Infinity') then raise exception 'Informe uma leitura válida.';end if;
 perform 1 from public.company_equipment where id=target for update;
 if not found then raise exception 'Equipamento não encontrado.';end if;
 select * into previous from public.equipment_usage where equipment_id=target for update;
 if km<previous.odometer_km or hours<previous.operating_hours then raise exception 'A leitura não pode ser menor que a última registrada.';end if;
 insert into public.equipment_usage(equipment_id,odometer_km,operating_hours,km_updated_at,hours_updated_at,updated_by)
 values(target,km,hours,case when km is not null then now() end,case when hours is not null then now() end,auth.uid())
 on conflict(equipment_id) do update set
  odometer_km=coalesce(excluded.odometer_km,equipment_usage.odometer_km),operating_hours=coalesce(excluded.operating_hours,equipment_usage.operating_hours),
  km_updated_at=coalesce(excluded.km_updated_at,equipment_usage.km_updated_at),hours_updated_at=coalesce(excluded.hours_updated_at,equipment_usage.hours_updated_at),updated_by=auth.uid();
end $$;

create function public.complete_equipment_maintenance(target uuid, operation uuid, expected_updated_at timestamptz, performed date,
 km numeric default null, hours numeric default null, workshop text default '', amount numeric default null, details text default '') returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.equipment_maintenance_plans; existing public.equipment_maintenance_records; recorded_at timestamptz;
begin
 if not public.can_access_maintenance_plan(target) then raise insufficient_privilege;end if;
 select * into strict p from public.equipment_maintenance_plans where id=target for update;
 select * into existing from public.equipment_maintenance_records where id=operation;
 if found then
  if existing.plan_id<>target or existing.created_by<>auth.uid() or existing.performed_on is distinct from performed or existing.odometer_km is distinct from km or existing.operating_hours is distinct from hours or existing.cost is distinct from amount or existing.provider is distinct from btrim(coalesce(workshop,'')) or existing.notes is distinct from btrim(coalesce(details,'')) then raise exception 'Este registro já foi utilizado com outros dados.';end if;
  return existing.id;
 end if;
 if not p.active then raise exception 'Reative o plano para registrar a manutenção.';end if;
 if p.updated_at is distinct from expected_updated_at then raise exception 'O plano foi atualizado. Reabra o registro para usar os dados atuais.';end if;
 if operation is null or performed is null or performed>(now() at time zone 'America/Sao_Paulo')::date or performed<p.last_done_on then raise exception 'Informe uma data válida, a partir da última manutenção.';end if;
 if km<0 or hours<0 or amount<0 or km::text in('NaN','Infinity','-Infinity') or hours::text in('NaN','Infinity','-Infinity') or amount::text in('NaN','Infinity','-Infinity') then raise exception 'Os valores precisam ser positivos ou zero.';end if;
 if (p.interval_km is not null and km is null) or (p.interval_hours is not null and hours is null) then raise exception 'Preencha a leitura usada pelo plano de manutenção.';end if;
 if km<p.last_done_km or hours<p.last_done_hours then raise exception 'A leitura não pode ser menor que a da última manutenção.';end if;
 if p.dumpster_id is not null and (km is not null or hours is not null) then raise exception 'Caçambas utilizam controle por data.';end if;
 insert into public.equipment_maintenance_records(id,plan_id,service_name,performed_on,odometer_km,operating_hours,provider,cost,notes,plan_snapshot,created_by)
 values(operation,target,p.name,performed,km,hours,btrim(coalesce(workshop,'')),amount,btrim(coalesce(details,'')),to_jsonb(p),auth.uid());
 update public.equipment_maintenance_plans set last_done_on=performed,last_done_km=km,last_done_hours=hours where id=target;
 if p.equipment_id is not null and (km is not null or hours is not null) then
  -- Uma manutenção antiga não reduz a leitura atual nem a apresenta como recente.
  perform 1 from public.company_equipment where id=p.equipment_id for update;
  recorded_at:=least(now(),(performed::timestamp+interval '12 hours') at time zone 'America/Sao_Paulo');
  insert into public.equipment_usage(equipment_id,odometer_km,operating_hours,km_updated_at,hours_updated_at,updated_by)
  values(p.equipment_id,km,hours,case when km is not null then recorded_at end,case when hours is not null then recorded_at end,auth.uid())
  on conflict(equipment_id) do update set
   km_updated_at=case when excluded.odometer_km>=coalesce(equipment_usage.odometer_km,-1) then greatest(equipment_usage.km_updated_at,excluded.km_updated_at) else equipment_usage.km_updated_at end,
   hours_updated_at=case when excluded.operating_hours>=coalesce(equipment_usage.operating_hours,-1) then greatest(equipment_usage.hours_updated_at,excluded.hours_updated_at) else equipment_usage.hours_updated_at end,
   odometer_km=greatest(equipment_usage.odometer_km,excluded.odometer_km),operating_hours=greatest(equipment_usage.operating_hours,excluded.operating_hours),updated_by=auth.uid();
 end if;
 return operation;
end $$;

-- Uma única regra de situação atende tanto à tela quanto aos avisos agendados.
create view public.equipment_maintenance_status with(security_invoker=true) as
 with due as (
 select p.*,u.odometer_km,u.operating_hours,u.km_updated_at,u.hours_updated_at,
  p.last_done_on+p.interval_days as due_on,
  p.last_done_km+p.interval_km as due_km,p.last_done_hours+p.interval_hours as due_hours,
  exists(select from public.equipment_maintenance_records r where r.plan_id=p.id) as has_history,
  case when p.equipment_id is not null then e.name else 'Caçamba '||d.code end as asset_name,
  coalesce(e.active,d.status<>'baixada',false) as asset_active
 from public.equipment_maintenance_plans p left join public.equipment_usage u on u.equipment_id=p.equipment_id
 left join public.company_equipment e on e.id=p.equipment_id left join public.dumpsters d on d.id=p.dumpster_id
 ), remaining as (
 select *, due_on-(now() at time zone 'America/Sao_Paulo')::date as remaining_days,
 due_km-odometer_km as remaining_km,due_hours-operating_hours as remaining_hours,
 (interval_days is null and interval_km is null and interval_hours is null) or
 (interval_days is not null and last_done_on is null) or (interval_km is not null and last_done_km is null) or (interval_hours is not null and last_done_hours is null) as needs_setup,
 (interval_km is not null and (odometer_km is null or odometer_km<last_done_km or km_updated_at is null or km_updated_at<now()-interval '30 days')) or
 (interval_hours is not null and (operating_hours is null or operating_hours<last_done_hours or hours_updated_at is null or hours_updated_at<now()-interval '30 days')) as needs_reading
 from due
 ) select *,case
  when not active or not asset_active then 'paused'
  when remaining_days<=0 or remaining_km<=0 or remaining_hours<=0 then 'overdue'
  when remaining_days<=notify_days or remaining_km<=notify_km or remaining_hours<=notify_hours then 'due_soon'
  when needs_setup then 'unconfigured'
  when needs_reading then 'needs_reading'
  else 'ok' end as status
 from remaining;
grant select on public.equipment_maintenance_status to authenticated,service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('equipment-maintenance','equipment-maintenance',false,15728640,array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif']);
create policy maintenance_storage_read on storage.objects for select to authenticated using(bucket_id='equipment-maintenance' and public.can_access_maintenance_file(name));
create policy maintenance_storage_insert on storage.objects for insert to authenticated with check(bucket_id='equipment-maintenance' and public.can_access_maintenance_file(name));
-- Regras restritivas também protegem este bucket de policies antigas permissivas.
create policy maintenance_storage_boundary on storage.objects as restrictive for all to authenticated using(bucket_id<>'equipment-maintenance' or public.can_access_maintenance_file(name)) with check(bucket_id<>'equipment-maintenance' or public.can_access_maintenance_file(name));
create policy maintenance_storage_anonymous_boundary on storage.objects as restrictive for all to anon using(bucket_id<>'equipment-maintenance') with check(bucket_id<>'equipment-maintenance');
create policy maintenance_storage_no_overwrite on storage.objects as restrictive for update to authenticated using(bucket_id<>'equipment-maintenance') with check(bucket_id<>'equipment-maintenance');
create policy maintenance_storage_preserve_history on storage.objects as restrictive for delete to authenticated using(bucket_id<>'equipment-maintenance' or (owner_id=auth.uid()::text and not exists(select from public.equipment_maintenance_files f where f.storage_path=name)));
-- Permite limpar somente um envio próprio que não tenha sido vinculado ao histórico.
create policy maintenance_storage_cleanup on storage.objects for delete to authenticated using(bucket_id='equipment-maintenance' and owner_id=auth.uid()::text and public.can_access_maintenance_file(name) and not exists(select from public.equipment_maintenance_files f where f.storage_path=name));

create unique index maintenance_notification_once on public.notifications(user_id,(metadata->>'plan_id'),(metadata->>'on')) where type='equipment_maintenance';
create function public.generate_equipment_maintenance_notifications() returns integer
language plpgsql security definer set search_path='' as $$
declare item record; recipient record; generated integer:=0; rows_added integer; today text:=(now() at time zone 'America/Sao_Paulo')::date::text;
begin
 for item in select * from public.equipment_maintenance_status where status in('overdue','due_soon') loop
  for recipient in select u.id from auth.users u where (u.banned_until is null or u.banned_until<=now())
   and not public.has_role(u.id,'client') and (public.has_role(u.id,'admin') or exists(select from public.user_permissions p where p.user_id=u.id and (case when item.equipment_id is not null then 'documents' else 'dumpsters' end)=any(p.permissions))) loop
   insert into public.notifications(user_id,type,title,body,metadata)
   values(recipient.id,'equipment_maintenance',case when item.status='overdue' then 'Manutenção pendente' else 'Manutenção se aproximando' end,
    item.asset_name||' · '||item.name||case when item.due_on is not null then ' · Prevista para '||to_char(item.due_on,'DD/MM/YYYY') else '' end||case when item.due_km is not null then ' · '||item.due_km::text||' km' else '' end||case when item.due_hours is not null then ' · '||item.due_hours::text||' h' else '' end,
    jsonb_build_object('plan_id',item.id,'equipment_id',item.equipment_id,'dumpster_id',item.dumpster_id,'on',today,'status',item.status))
   on conflict do nothing;
   get diagnostics rows_added=row_count;generated:=generated+rows_added;
  end loop;
 end loop;
 return generated;
end $$;

-- Não envia um aviso pendente após a manutenção ser registrada ou o acesso revogado.
create function public.maintenance_push_is_current(recipient uuid, details jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select not public.has_role(recipient,'client') and details->>'on'=(now() at time zone 'America/Sao_Paulo')::date::text
 and exists(select from public.equipment_maintenance_status p where p.id::text=details->>'plan_id' and p.status in('overdue','due_soon')
 and (public.has_role(recipient,'admin') or exists(select from public.user_permissions u where u.user_id=recipient and (case when p.equipment_id is not null then 'documents' else 'dumpsters' end)=any(u.permissions))))
$$;

do $$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
 ('can_manage_maintenance','can_access_maintenance_plan','can_access_maintenance_record','can_access_maintenance_file','guard_maintenance_plan','record_equipment_usage','complete_equipment_maintenance','generate_equipment_maintenance_notifications','maintenance_push_is_current') loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
grant execute on function public.can_manage_maintenance(uuid,uuid),public.can_access_maintenance_plan(uuid),public.can_access_maintenance_record(uuid),public.can_access_maintenance_file(text),public.record_equipment_usage(uuid,numeric,numeric),public.complete_equipment_maintenance(uuid,uuid,timestamptz,date,numeric,numeric,text,numeric,text) to authenticated;
select cron.schedule('residual-equipment-maintenance','0 11 * * *','select public.generate_equipment_maintenance_notifications();');
notify pgrst,'reload schema';
commit;
