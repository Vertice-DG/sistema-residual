begin;
-- One commercial identity can originate in a proposal or directly in a contract.
-- Existing proposal_id columns keep their values and API compatibility. Standalone
-- identities never create a row in proposals or enter the proposal approval queue.
create table public.commercial_sources (
 id uuid primary key,
 proposal_id uuid unique references public.proposals(id) on delete cascade,
 client_id uuid references public.clients(id) on delete restrict,
 snapshot jsonb,
 created_by uuid references auth.users(id), created_at timestamptz not null default now(),
 check ((proposal_id is not null and id=proposal_id and snapshot is null)
     or (proposal_id is null and client_id is not null and jsonb_typeof(snapshot)='object'))
);
alter table public.commercial_sources enable row level security;
revoke all on public.commercial_sources from public,anon,authenticated;
insert into public.commercial_sources(id,proposal_id) select id,id from public.proposals;
create function public.link_proposal_commercial_source() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.commercial_sources(id,proposal_id) values(new.id,new.id); return new;end $$;
revoke all on function public.link_proposal_commercial_source() from public,anon,authenticated;
create trigger proposal_commercial_source after insert on public.proposals for each row execute function public.link_proposal_commercial_source();
create view public.commercial_source_data as
 select p.* from public.proposals p
 union all
 select p.* from public.commercial_sources s cross join lateral jsonb_populate_record(null::public.proposals,s.snapshot||jsonb_build_object('id',s.id,'client_id',s.client_id)) p
 where s.proposal_id is null;
revoke all on public.commercial_source_data from public,anon,authenticated;

alter table public.residual_contracts drop constraint residual_contracts_proposal_id_fkey;
alter table public.residual_contracts add constraint residual_contracts_commercial_source_fkey foreign key(proposal_id) references public.commercial_sources(id) on delete restrict;
alter table public.equipment_events drop constraint equipment_events_proposal_id_fkey;
alter table public.equipment_events add constraint equipment_events_commercial_source_fkey foreign key(proposal_id) references public.commercial_sources(id) on delete restrict;
alter table public.operational_delivery_photos drop constraint operational_delivery_photos_proposal_id_fkey;
alter table public.operational_delivery_photos add constraint operational_delivery_photos_commercial_source_fkey foreign key(proposal_id) references public.commercial_sources(id) on delete restrict;
alter table public.contract_receipts drop constraint contract_receipts_proposal_id_fkey;
alter table public.contract_receipts add constraint contract_receipts_commercial_source_fkey foreign key(proposal_id) references public.commercial_sources(id) on delete restrict;
alter table public.proposal_billing_dates drop constraint proposal_billing_dates_proposal_id_fkey;
alter table public.proposal_billing_dates add constraint proposal_billing_dates_commercial_source_fkey foreign key(proposal_id) references public.commercial_sources(id) on delete cascade;

alter table public.residual_contracts add column document_kind text not null default 'generated' check(document_kind in ('generated','attached')), add column requires_signature boolean not null default true;
create table public.contract_documents(
 contract_id uuid primary key references public.residual_contracts(proposal_id) on delete cascade,
 path text not null unique, name text not null check(length(name) between 1 and 250),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'), size bigint not null check(size between 1 and 20971520),
 extracted_text text not null default '' check(length(extracted_text)<=65000),
 actor uuid not null references auth.users(id),created_at timestamptz not null default now()
);
alter table public.contract_documents enable row level security;
revoke all on public.contract_documents from public,anon,authenticated;
grant select on public.contract_documents to authenticated;
create policy contract_documents_read on public.contract_documents for select to authenticated using(not public.has_role(auth.uid(),'client') and (public.has_app_permission('proposals') or public.has_app_permission('operations')));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('contract-attachments','contract-attachments',false,20971520,array['application/pdf']);
create policy contract_attachment_upload on storage.objects for insert to authenticated with check(bucket_id='contract-attachments' and (storage.foldername(name))[1]=auth.uid()::text and public.has_app_permission('proposals') and not public.has_role(auth.uid(),'client') and lower(storage.extension(name))='pdf');
create policy contract_attachment_read on storage.objects for select to authenticated using(bucket_id='contract-attachments' and not public.has_role(auth.uid(),'client') and ((public.has_app_permission('proposals') and (storage.foldername(name))[1]=auth.uid()::text) or exists(select from public.contract_documents d where d.path=storage.objects.name)));
-- A trusted server hashes the actual stored bytes before they can be signed.
create table public.verified_contract_uploads(path text primary key,object_id uuid not null,sha256 text not null,size bigint not null,actor uuid not null);
alter table public.verified_contract_uploads enable row level security;
revoke all on public.verified_contract_uploads from public,anon,authenticated;
create function public.contract_upload_identity(file_path text) returns uuid language sql stable security definer set search_path='' as $$select id from storage.objects where bucket_id='contract-attachments' and name=file_path$$;
revoke all on function public.contract_upload_identity(text) from public,anon,authenticated;
grant execute on function public.contract_upload_identity(text) to service_role;
create function public.verify_contract_upload(file_path text,object_id uuid,file_hash text,file_size bigint,actor uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if file_hash !~ '^[0-9a-f]{64}$' or file_size not between 1 and 20971520 or file_path not like actor::text||'/%/contract.pdf' then raise exception 'Arquivo inválido.';end if;
 perform 1 from storage.objects where bucket_id='contract-attachments' and name=file_path and id=object_id and (metadata->>'size')::bigint=file_size for update;
 if not found then raise exception 'Arquivo alterado.';end if;
 insert into public.verified_contract_uploads values(file_path,object_id,file_hash,file_size,actor) on conflict(path) do update set object_id=excluded.object_id,sha256=excluded.sha256,size=excluded.size,actor=excluded.actor;
end $$;
revoke all on function public.verify_contract_upload(text,uuid,text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.verify_contract_upload(text,uuid,text,bigint,uuid) to service_role;
-- Fixed contractual amounts create dated receivables exactly once. Measured
-- services continue through execution and the existing billing review screen.
create table public.contract_billing_rules(
 contract_id uuid primary key references public.residual_contracts(proposal_id) on delete cascade,
 config jsonb not null,actor uuid not null references auth.users(id),created_at timestamptz not null default now()
);
alter table public.contract_billing_rules enable row level security;
revoke all on public.contract_billing_rules from public,anon,authenticated;
grant select on public.contract_billing_rules to authenticated;
create policy contract_billing_rules_read on public.contract_billing_rules for select to authenticated using(not public.has_role(auth.uid(),'client') and (public.has_app_permission('proposals') or public.has_app_permission('finance')));
create table public.contract_scheduled_receipts(contract_id uuid not null references public.contract_billing_rules(contract_id),due_on date not null,receipt_id uuid not null unique references public.contract_receipts(id),primary key(contract_id,due_on));
alter table public.contract_scheduled_receipts enable row level security;
revoke all on public.contract_scheduled_receipts from public,anon,authenticated;
create function public.generate_fixed_contract_receipts(target uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.residual_contracts; rule jsonb;p public.commercial_source_data;due date;first_due date;receipt uuid;part integer:=0;cents bigint;label text;
begin
 select * into r from public.residual_contracts where proposal_id=target for update;
 if not found or r.starts_on is null or r.ends_on is null then return;end if;
 if r.requires_signature and (select count(*) from public.contract_signatures where proposal_id=target)<>2 then return;end if;
 select config into rule from public.contract_billing_rules where contract_id=target;
 if rule->>'mode' is distinct from 'fixed' then return;end if;
 select * into p from public.commercial_source_data where id=target;
 first_due:=(rule->>'first_due')::date;cents:=(rule->>'amount_cents')::bigint;
 if first_due<r.starts_on or first_due>r.ends_on then raise exception 'O primeiro vencimento precisa estar dentro da vigência.';end if;
 loop
  due:=(first_due+make_interval(months=>part))::date;
  exit when due>r.ends_on or (part>0 and rule->>'frequency'='once');
  if part>=120 then raise exception 'A programação aceita até 120 parcelas. Confira a vigência.';end if;
  if not exists(select from public.contract_scheduled_receipts where contract_id=target and due_on=due) then
   receipt:=gen_random_uuid();label:=case when rule->>'frequency'='monthly' then 'Mensalidade contratual - '||to_char(due,'MM/YYYY') else 'Valor fixo contratual' end;
   insert into public.contract_receipts(id,proposal_id,client_id,client_name,contract_number,service_on,due_on,amount_cents,lines,terms,method)
   values(receipt,target,p.client_id,p.client_name,r.number,greatest(r.starts_on,date_trunc('month',due)::date),due,cents,jsonb_build_array(jsonb_build_object('label',label,'unit',case when rule->>'frequency'='monthly' then 'mês' else 'unidade' end,'quantity',1,'billed',1,'rate',cents/100.0,'cents',cents)),coalesce(p.content->>'payment_terms',''),rule->>'method');
   insert into public.contract_scheduled_receipts values(target,due,receipt);
  end if;
  part:=part+1;
 end loop;
end $$;
revoke all on function public.generate_fixed_contract_receipts(uuid) from public,anon,authenticated;
create function public.sync_fixed_contract_receipts() returns trigger language plpgsql security definer set search_path='' as $$begin perform public.generate_fixed_contract_receipts(new.proposal_id);return new;end $$;
revoke all on function public.sync_fixed_contract_receipts() from public,anon,authenticated;
create trigger fixed_contract_period after update of starts_on,ends_on on public.residual_contracts for each row execute function public.sync_fixed_contract_receipts();
-- File ownership is checked again in the creation transaction. Linked files are immutable.
create function public.create_independent_contract(target uuid,customer uuid,contract_number text,details jsonb,document text,attachment jsonb default null,activation jsonb default null,billing jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare c public.clients; saved jsonb; k text; g jsonb; i jsonb; object_size bigint;
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 if billing is not null then
  if jsonb_typeof(billing) is distinct from 'object' or billing-array['mode','frequency','amount_cents','first_due','method']<>'{}'::jsonb or billing->>'mode' is distinct from 'fixed' or not billing ?& array['mode','frequency','amount_cents','first_due','method'] or coalesce(billing->>'frequency','') not in ('once','monthly') or coalesce(billing->>'method','') not in ('Boleto','Transferência') or coalesce(billing->>'amount_cents','') !~ '^[1-9][0-9]{0,10}$' or coalesce(billing->>'first_due','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Confira as condições do contas a receber.';end if;
  perform (billing->>'first_due')::date;
 end if;
 if activation is not null and (attachment is null or jsonb_typeof(activation) is distinct from 'object' or not activation ?& array['starts_on','ends_on'] or activation-array['starts_on','ends_on']<>'{}'::jsonb or activation->>'starts_on' is null or activation->>'ends_on' is null or (activation->>'starts_on')::date>(now() at time zone 'America/Sao_Paulo')::date or (activation->>'ends_on')::date<(now() at time zone 'America/Sao_Paulo')::date or (activation->>'ends_on')::date<(activation->>'starts_on')::date) then raise exception 'Confira as datas do contrato ativo.';end if;
 if target is null or nullif(trim(contract_number),'') is null or length(contract_number)>80 or length(trim(document)) not between 100 and 100000 then raise exception 'Confira o número e o texto do contrato.';end if;
 if exists(select from public.residual_contracts r join public.commercial_sources s on s.id=r.proposal_id left join public.contract_documents d on d.contract_id=r.proposal_id where r.proposal_id=target and r.creator=auth.uid() and s.proposal_id is null and s.client_id=customer and r.number=trim(contract_number) and r.body=document and (select b.config from public.contract_billing_rules b where b.contract_id=target) is not distinct from billing and r.starts_on is not distinct from (activation->>'starts_on')::date and r.ends_on is not distinct from (activation->>'ends_on')::date and s.snapshot->>'service_address' is not distinct from details->>'service_address' and s.snapshot->>'subject'=details->>'subject' and s.snapshot->'content'->'groups'=details->'groups' and s.snapshot->'content'->'equipment'=details->'equipment' and s.snapshot->'content'->'waste_summary'=details->'scope' and s.snapshot->'content'->'payment_terms'=details->'payment_terms' and s.snapshot->'content'->'due_days'=details->'due_days' and s.snapshot->'content'->'term_months'=details->'term_months' and ((attachment is null and r.document_kind='generated') or (r.document_kind='attached' and d.path=attachment->>'path' and d.sha256=attachment->>'sha256' and d.name=attachment->>'name' and d.size=(attachment->>'size')::bigint))) then return target;end if;
 select * into c from public.clients where id=customer and is_active;
 if not found then raise exception 'Selecione um cliente cadastrado e ativo.';end if;
 if jsonb_typeof(details) is distinct from 'object' or octet_length(details::text)>150000 or not details ?& array['subject','equipment','scope','payment_terms','due_days','groups','term_months'] or details-array['subject','equipment','scope','payment_terms','due_days','groups','term_months','service_address']<>'{}'::jsonb then raise exception 'Dados do contrato inválidos.';end if;
 foreach k in array array['subject','equipment','scope','payment_terms'] loop
  if jsonb_typeof(details->k) is distinct from 'string' or length(details->>k)>20000 then raise exception 'Campo inválido: %',k;end if;
 end loop;
 if nullif(trim(details->>'subject'),'') is null or (details->>'due_days' is not null and (details->>'due_days') !~ '^[0-9]{1,3}$') or (details->>'term_months' is not null and (details->>'term_months') !~ '^[1-9][0-9]{0,2}$') or (attachment is null and (details->>'due_days' is null or details->>'term_months' is null)) then raise exception 'Confira assunto, prazo e vencimento.';end if;
 if jsonb_typeof(details->'groups') is distinct from 'array' or jsonb_array_length(details->'groups')>100 then raise exception 'Preços inválidos.';end if;
 for g in select * from jsonb_array_elements(details->'groups') loop
  if jsonb_typeof(g) is distinct from 'object' or jsonb_typeof(g->'items') is distinct from 'array' or jsonb_array_length(g->'items')>100 then raise exception 'Grupo de preços inválido.';end if;
  for i in select * from jsonb_array_elements(g->'items') loop
   if jsonb_typeof(i) is distinct from 'object' or jsonb_typeof(i->'description') is distinct from 'string' or jsonb_typeof(i->'unit') is distinct from 'string' or coalesce(i->>'unit','')='' then raise exception 'Item inválido.';end if;
   if i->'price' is not null and i->'price'<>'null'::jsonb and (jsonb_typeof(i->'price')<>'number' or (i->>'price')::numeric<0 or (i->>'price')::numeric>999999999) then raise exception 'Preço inválido.';end if;
  end loop;
 end loop;
 if attachment is not null then
  if jsonb_typeof(attachment) is distinct from 'object' or not attachment ?& array['path','name','sha256','size'] or attachment-array['path','name','sha256','size','extracted_text']<>'{}'::jsonb then raise exception 'Anexo inválido.';end if;
  if attachment->>'path' <> auth.uid()::text||'/'||target::text||'/contract.pdf' then raise exception 'Caminho do anexo inválido.';end if;
  select (metadata->>'size')::bigint into object_size from storage.objects where bucket_id='contract-attachments' and name=attachment->>'path' and lower(metadata->>'mimetype')='application/pdf';
  if not exists(select from public.verified_contract_uploads v join storage.objects o on o.id=v.object_id and o.bucket_id='contract-attachments' and o.name=v.path where v.path=attachment->>'path' and v.sha256=attachment->>'sha256' and v.size=object_size and v.actor=auth.uid()) then raise exception 'Confira o PDF no servidor antes de cadastrar.';end if;
  if not found or object_size is distinct from (attachment->>'size')::bigint then raise exception 'Envie o PDF antes de cadastrar o contrato.';end if;
 end if;
 if details ? 'service_address' and (jsonb_typeof(details->'service_address') is distinct from 'string' or length(details->>'service_address')>1000) then raise exception 'Endereço inválido.';end if;
 saved:=jsonb_build_object('id',target,'client_id',customer,'number',0,'year',extract(year from (now() at time zone 'America/Sao_Paulo'))::integer,
  'client_name',coalesce(nullif(c.legal_name,''),c.name),'client_cnpj',c.cnpj,'client_phone',c.phone,'client_email',c.email,'client_contact',c.responsible,'client_city',c.commercial_city,
  'service_address',details->>'service_address','subject',details->>'subject','template','residuos_peso','status','aprovada','issued_on',(now() at time zone 'America/Sao_Paulo')::date,'created_at',now(),'updated_at',now(),'history','[]'::jsonb,
  'content',jsonb_build_object('groups',details->'groups','equipment',details->>'equipment','waste_summary',details->>'scope','site','','separate_wastes',false,'billing','por_servico','due_days',(details->>'due_days')::integer,'payment_terms',details->>'payment_terms','extra_notes','','term_months',(details->>'term_months')::integer));
 insert into public.commercial_sources(id,client_id,snapshot,created_by) values(target,customer,saved,auth.uid());
 insert into public.residual_contracts(proposal_id,number,body,creator,document_kind,requires_signature,starts_on,ends_on) values(target,trim(contract_number),document,auth.uid(),case when attachment is null then 'generated' else 'attached' end,attachment is null,(activation->>'starts_on')::date,(activation->>'ends_on')::date);
 if attachment is not null then insert into public.contract_documents(contract_id,path,name,sha256,size,actor,extracted_text) values(target,attachment->>'path',attachment->>'name',attachment->>'sha256',object_size,auth.uid(),coalesce(attachment->>'extracted_text',''));end if;
 if billing is not null then insert into public.contract_billing_rules(contract_id,config,actor) values(target,billing,auth.uid());perform public.generate_fixed_contract_receipts(target);end if;
 return target;
end $$;
revoke all on function public.create_independent_contract(uuid,uuid,text,jsonb,text,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.create_independent_contract(uuid,uuid,text,jsonb,text,jsonb,jsonb,jsonb) to authenticated;
create function public.contract_document_hash(target uuid) returns text language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(r.number,r.body,r.document_kind,d.sha256)::text,'UTF8')),'hex') from public.residual_contracts r left join public.contract_documents d on d.contract_id=r.proposal_id where r.proposal_id=target and not public.has_role(auth.uid(),'client') and (public.has_app_permission('operations') or public.has_app_permission('proposals'))
$$;
revoke all on function public.contract_document_hash(uuid) from public,anon;
grant execute on function public.contract_document_hash(uuid) to authenticated;
create function public.contract_source(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.has_role(auth.uid(),'client') or not(public.has_app_permission('proposals') or public.has_app_permission('operations')) then raise insufficient_privilege;end if;
 return (select to_jsonb(p)-'history'||jsonb_build_object('contract_number',r.number,'registered_address',c.address) from public.residual_contracts r join public.commercial_source_data p on p.id=r.proposal_id left join public.clients c on c.id=p.client_id where r.proposal_id=target);
end $$;
revoke all on function public.contract_source(uuid) from public,anon;
grant execute on function public.contract_source(uuid) to authenticated;
drop policy contract_read on public.residual_contracts;
create policy contract_read on public.residual_contracts for select to authenticated using(not public.has_role(auth.uid(),'client') and (public.has_app_permission('proposals') or public.has_app_permission('operations')));

create or replace view public.contract_register with(security_barrier=true) as
SELECT r.proposal_id,
    r.number,
    r.created_at,
    r.starts_on,
    r.ends_on,
    p.number AS proposal_number,
    p.year,
    p.client_name,
    p.client_cnpj,
    p.subject,
    coalesce(("substring"(r.body, '(?i)vigência pelo prazo de ([0-9]{1,3})(?:\s*\([^)]*\))?\s+meses'::text))::integer, (p.content->>'term_months')::integer) AS term_months,
    "substring"(r.body, '(?i)CLÁUSULA SEGUNDA[^[:cntrl:]]+'::text) AS term_clause,
        CASE
            WHEN (r.requires_signature AND ((a.party IS NULL) OR (b.party IS NULL))) THEN 'assinatura'::text
            WHEN (r.starts_on IS NULL) THEN 'aguardando'::text
            WHEN (r.starts_on > ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date) THEN 'agendado'::text
            WHEN (r.ends_on < ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date) THEN 'encerrado'::text
            ELSE 'ativo'::text
        END AS status,
    a.signer AS customer_signer,
    a.signed_on AS customer_signed_on,
    b.signer AS residual_signer,
    b.signed_on AS residual_signed_on, r.document_kind, r.requires_signature, (select s.proposal_id from public.commercial_sources s where s.id=r.proposal_id) as source_proposal_id, public.contract_document_hash(r.proposal_id) as document_hash
   FROM (((residual_contracts r
     JOIN public.commercial_source_data p ON ((p.id = r.proposal_id)))
     LEFT JOIN contract_signatures a ON (((a.proposal_id = r.proposal_id) AND (a.party = 'cliente'::text))))
     LEFT JOIN contract_signatures b ON (((b.proposal_id = r.proposal_id) AND (b.party = 'residual'::text))))
  WHERE ((has_app_permission('proposals'::text) OR has_app_permission('operations'::text)) AND (NOT has_role(auth.uid(), 'client'::app_role)));
create or replace view public.operational_queue with(security_barrier=true) as
SELECT p.id,
    p.year,
    p.number,
    p.client_name,
    p.subject,
    COALESCE(s.issued, false) AS issued,
    COALESCE(s.revision, 0) AS revision
   FROM (public.commercial_source_data p
     LEFT JOIN operational_slips s ON ((s.proposal_id = p.id)))
  WHERE ((p.status = 'aprovada'::text) AND has_app_permission('operations'::text) AND (NOT has_role(auth.uid(), 'client'::app_role)));
create or replace view public.equipment_queue with(security_barrier=true) as
SELECT q.id,
    q.year,
    q.number,
    q.client_name,
    q.subject,
    q.issued,
    q.revision,
    p.service_address,
    (p.content ->> 'site'::text) AS site,
    (p.content ->> 'equipment'::text) AS equipment,
    (p.content ->> 'waste_summary'::text) AS residue,
    ( SELECT
                CASE
                    WHEN (count(*) = 1) THEN min(((i.value ->> 'price'::text))::numeric)
                    ELSE NULL::numeric
                END AS "case"
           FROM (jsonb_array_elements((p.content -> 'groups'::text)) g(value)
             CROSS JOIN LATERAL jsonb_array_elements((g.value -> 'items'::text)) i(value))
          WHERE (((i.value ->> 'description'::text) ~* '\mtroca\M'::text) AND (jsonb_typeof((i.value -> 'price'::text)) = 'number'::text))) AS exchange_price
   FROM (operational_queue q
     JOIN public.commercial_source_data p ON ((p.id = q.id)));
create function public.contract_ready_for_operations(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.residual_contracts r where r.proposal_id=target and (r.ends_on is null or r.ends_on>=(now() at time zone 'America/Sao_Paulo')::date) and not public.has_role(auth.uid(),'client') and (public.has_app_permission('operations') or public.has_app_permission('proposals')) and (not r.requires_signature or exists(select from public.contract_signatures s where s.proposal_id=target and s.party='cliente')))
$$;
revoke all on function public.contract_ready_for_operations(uuid) from public,anon;
grant execute on function public.contract_ready_for_operations(uuid) to authenticated;

create or replace view public.delivery_workspace with(security_barrier=true) as
SELECT q.id,
    q.year,
    q.number,
    q.client_name,
    q.subject,
    q.issued,
    q.revision,
    q.service_address,
    q.site,
    q.equipment,
    q.residue,
    q.exchange_price,
    c.address AS registered_address,
    p.client_contact,
    p.client_phone,
    (e.id IS NOT NULL) AS delivered,
    e.service_day AS delivery_day,
    (e.fields ->> 'address'::text) AS delivered_address,
    (e.fields ->> 'equipment'::text) AS delivered_equipment,
    d.plan AS delivery_plan, (select r.number from public.residual_contracts r where r.proposal_id=q.id) as contract_number
   FROM ((((equipment_queue q
     JOIN public.commercial_source_data p ON ((p.id = q.id)))
     LEFT JOIN clients c ON ((c.id = p.client_id)))
     LEFT JOIN equipment_events e ON (((e.proposal_id = q.id) AND (e.kind = 'entrega'::text))))
     LEFT JOIN contract_delivery_dispatches d ON ((d.proposal_id = q.id)))
  WHERE ((e.id IS NOT NULL) OR ((d.proposal_id IS NOT NULL) AND public.contract_ready_for_operations(q.id)));
create or replace view public.approved_billing with(security_barrier=true) as
SELECT p.id,
    p.year,
    p.number,
    p.client_name,
    p.client_cnpj,
    p.client_phone,
    p.client_contact,
    p.client_email,
    p.client_city,
    p.service_address,
    p.subject,
    p.template,
    p.content,
    p.client_id,
    c.address AS registered_address,
    c.legal_name,
    c.state_registration,
    c.municipal_registration,
        CASE
            WHEN (p.template = 'assessoria'::text) THEN d.base_date
            ELSE e.service_day
        END AS base_date,
    e.service_day AS pickup_day,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', x.id, 'day', x.service_day, 'amount', x.amount) ORDER BY x.seq) AS jsonb_agg
           FROM equipment_events x
          WHERE ((x.proposal_id = p.id) AND (x.kind = 'troca'::text))), '[]'::jsonb) AS exchanges
   FROM (((equipment_events e
     CROSS JOIN LATERAL jsonb_populate_record(NULL::proposals, e.commercial_snapshot) p(id, year, number, template, status, issued_on, issue_city, validity_days, subject, client_name, client_cnpj, client_city, client_phone, client_email, client_contact, content, sent_on, decided_on, decision_note, history, created_by, created_at, updated_at, client_id, service_address))
     LEFT JOIN clients c ON ((c.id = p.client_id)))
     LEFT JOIN proposal_billing_dates d ON ((d.proposal_id = p.id)))
  WHERE ((e.kind = 'retirada'::text) AND has_app_permission('finance'::text) AND (NOT has_role(auth.uid(), 'client'::app_role)));
create or replace view public.receipt_contract_sources with(security_barrier=true) as
select p.id,p.number,p.year,p.client_id,p.client_name,p.template,coalesce(b.content,p.content) content,r.number contract_number,b.pickup_day,b.base_date,coalesce(b.exchanges,'[]'::jsonb) exchanges
from public.residual_contracts r join public.commercial_source_data p on p.id=r.proposal_id left join public.approved_billing b on b.id=p.id
where public.has_app_permission('finance') and not public.has_role(auth.uid(),'client') and (not r.requires_signature or (select count(*) from public.contract_signatures s where s.proposal_id=r.proposal_id)=2) and not exists(select from public.contract_billing_rules br where br.contract_id=r.proposal_id and br.config->>'mode'='fixed');
create or replace view public.client_active_receipt_contracts with(security_barrier=true) as
select r.number,r.starts_on,r.ends_on,p.subject from public.residual_contracts r join public.commercial_source_data p on p.id=r.proposal_id
where public.has_role(auth.uid(),'client') and p.client_id=public.current_client_id() and (now() at time zone 'America/Sao_Paulo')::date between r.starts_on and r.ends_on and (not r.requires_signature or (select count(*) from public.contract_signatures s where s.proposal_id=r.proposal_id)=2);
create or replace view public.pending_contract_deliveries with(security_barrier=true) as
select r.* from public.contract_register r where public.contract_ready_for_operations(r.proposal_id)
and not exists(select from public.contract_delivery_dispatches d where d.proposal_id=r.proposal_id)
and not exists(select from public.equipment_events e where e.proposal_id=r.proposal_id and e.kind='entrega');

CREATE OR REPLACE FUNCTION public.complete_equipment_event(target uuid, request_id uuid, previous integer, action text, details jsonb, agreed numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare last_event public.equipment_events; day date; key text;
begin
 if auth.uid() is null or not public.has_app_permission('operations') or public.has_role(auth.uid(),'client') then raise insufficient_privilege; end if;
 perform 1 from public.commercial_sources where id=target for update;
 if not found or not exists(select from public.commercial_source_data p where p.id=target and p.status='aprovada') then raise exception 'Contrato indisponível para operação.';end if;
 if exists(select from public.equipment_events where id=request_id and proposal_id=target and kind=action and fields=details and amount is not distinct from agreed) then return; end if;
 select * into last_event from public.equipment_events where proposal_id=target order by seq desc limit 1;
 if coalesce(last_event.seq,0)<>previous then raise exception 'A ficha foi atualizada. Reabra a operação.'; end if;
 if (last_event.id is null and action<>'entrega') or (last_event.id is not null and (action='entrega' or last_event.kind='retirada')) then raise exception 'Operação fora de sequência.'; end if;
 if jsonb_typeof(details) is distinct from 'object' or octet_length(details::text)>240000 then raise exception 'Ficha inválida.'; end if;
 for key in select jsonb_object_keys(details) loop
 if jsonb_typeof(details->key)<>'string' then raise exception 'Campo inválido.'; end if;
 if key in ('driverSignature','clientSignature') then
 if details->>key<>'' and (length(details->>key)>100000 or details->>key !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$') then raise exception 'Assinatura inválida.'; end if;
 elsif key not in ('company','address','equipment','day','residue','notes','driver','clientSigner','replacement') or length(details->>key)>1000 then raise exception 'Campo inválido.'; end if;
 end loop;
 foreach key in array array['company','equipment','address','day'] loop
 if nullif(trim(details->>key),'') is null then raise exception 'Preencha empresa, equipamento, endereço e data.'; end if; end loop;
 day:=(details->>'day')::date;
 if day> (now() at time zone 'America/Sao_Paulo')::date or day<last_event.service_day then raise exception 'Confira a data da execução.'; end if;
 if action='troca' and (agreed is null or agreed<0 or agreed<>round(agreed,2) or nullif(trim(details->>'replacement'),'') is null) then raise exception 'Informe o equipamento entregue na troca e o valor acordado.'; end if;
 insert into public.equipment_events values(request_id,target,coalesce(last_event.seq,0)+1,action,day,details,agreed,auth.uid(),
 case when action='retirada' then (select to_jsonb(p) - 'history' from public.commercial_source_data p where p.id=target) end);
end $function$;
CREATE OR REPLACE FUNCTION public.operational_addresses(proposal uuid)
 RETURNS TABLE(customer uuid, address text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select c.id,a.address from public.operational_queue q join public.commercial_source_data p on p.id=q.id join public.clients c on c.id=p.client_id
 left join lateral (select c.address union select b.address from public.client_branches b where b.client_id=c.id and b.is_active) a on true where q.id=proposal
$function$;

-- Delivery validation and itinerary belong to Operations, with optimistic concurrency.
alter table public.contract_delivery_dispatches add column revision integer not null default 1, add column route_position integer not null default 0;
create table public.delivery_validation_history(id bigint generated always as identity primary key,contract_id uuid not null references public.residual_contracts(proposal_id),actor uuid not null,document_hash text not null,before_plan jsonb,after_plan jsonb not null,created_at timestamptz not null default now());
alter table public.delivery_validation_history enable row level security;
revoke all on public.delivery_validation_history from public,anon,authenticated;
grant select on public.delivery_validation_history to authenticated;
create policy delivery_validation_read on public.delivery_validation_history for select to authenticated using(public.has_app_permission('operations') and not public.has_role(auth.uid(),'client'));
create function public.validate_contract_delivery(target uuid,expected_revision integer,expected_document text,details jsonb) returns void language plpgsql security definer set search_path='' as $$
declare key text; existing public.contract_delivery_dispatches;
begin
 if auth.uid() is null or not public.has_app_permission('operations') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 perform 1 from public.commercial_sources where id=target for update;
 perform 1 from public.residual_contracts where proposal_id=target for update;
 if not found or not public.contract_ready_for_operations(target) then raise exception 'Aguarde a assinatura do cliente ou anexe o contrato.';end if;
 if expected_document is distinct from public.contract_document_hash(target) then raise exception 'O documento mudou. Confira a versão atual antes de validar.';end if;
 select * into existing from public.contract_delivery_dispatches where proposal_id=target for update;
 if expected_revision is distinct from coalesce(existing.revision,0) then raise exception 'A entrega mudou em outra tela. Reabra antes de salvar.';end if;
 if exists(select from public.equipment_events where proposal_id=target and kind='entrega') then raise exception 'A entrega já foi realizada.';end if;
 if jsonb_typeof(details) is distinct from 'object' or octet_length(details::text)>5000 then raise exception 'Ficha inválida.';end if;
 for key in select jsonb_object_keys(details) loop
  if key not in ('cep','street','number','complement','district','city','uf','date','time','equipment') or jsonb_typeof(details->key)<>'string' or length(details->>key)>250 then raise exception 'Campo inválido.';end if;
 end loop;
 foreach key in array array['cep','street','number','district','city','uf','date','equipment'] loop
  if nullif(trim(details->>key),'') is null then raise exception 'Preencha endereço, equipamento e data.';end if;
 end loop;
 if details->>'cep' !~ '^[0-9]{5}-?[0-9]{3}$' or details->>'uf' !~ '^[A-Z]{2}$' or details->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (coalesce(details->>'time','')<>'' and details->>'time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then raise exception 'Confira CEP, UF, data e horário.';end if;
 perform (details->>'date')::date;
 insert into public.delivery_validation_history(contract_id,actor,document_hash,before_plan,after_plan) values(target,auth.uid(),expected_document,existing.plan,details);
 insert into public.contract_delivery_dispatches(proposal_id,plan,actor) values(target,details,auth.uid())
 on conflict(proposal_id) do update set plan=excluded.plan,actor=excluded.actor,dispatched_at=now(),revision=contract_delivery_dispatches.revision+1,route_position=case when contract_delivery_dispatches.plan->>'date'=details->>'date' then contract_delivery_dispatches.route_position else 0 end;
end $$;
revoke all on function public.validate_contract_delivery(uuid,integer,text,jsonb) from public,anon;
grant execute on function public.validate_contract_delivery(uuid,integer,text,jsonb) to authenticated;
revoke execute on function public.dispatch_contract_delivery(uuid,jsonb) from authenticated;
create or replace function public.require_dispatched_delivery() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='entrega' and (not exists(select from public.contract_delivery_dispatches where proposal_id=new.proposal_id) or not public.contract_ready_for_operations(new.proposal_id)) then raise exception 'O Operacional precisa validar o contrato e o endereço antes de concluir a entrega.';end if;
 return new;
end $$;
create view public.delivery_itinerary with(security_barrier=true) as
select d.proposal_id,r.number contract_number,p.client_name,p.subject,d.plan,d.revision,d.route_position,d.dispatched_at,
 exists(select from public.equipment_events e where e.proposal_id=d.proposal_id and e.kind='entrega') delivered,
 public.contract_document_hash(r.proposal_id) document_hash
from public.contract_delivery_dispatches d join public.residual_contracts r on r.proposal_id=d.proposal_id join public.commercial_source_data p on p.id=r.proposal_id
where public.has_app_permission('operations') and not public.has_role(auth.uid(),'client') and public.contract_ready_for_operations(r.proposal_id);
revoke all on public.delivery_itinerary from public,anon;
grant select on public.delivery_itinerary to authenticated;
create function public.reorder_delivery_itinerary(day date,ordered_ids uuid[],expected_versions jsonb) returns void language plpgsql security definer set search_path='' as $$
declare item record; index integer:=0;
begin
 if auth.uid() is null or not public.has_app_permission('operations') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 if day is null or cardinality(ordered_ids) not between 1 and 100 or jsonb_typeof(expected_versions) is distinct from 'object' or (select count(distinct x) from unnest(ordered_ids)x)<>cardinality(ordered_ids) then raise exception 'Itinerário inválido.';end if;
 perform 1 from public.commercial_sources where id=any(ordered_ids) order by id for update;
 perform 1 from public.contract_delivery_dispatches where proposal_id=any(ordered_ids) order by proposal_id for update;
 for item in select d.* from unnest(ordered_ids) with ordinality x(id,pos) left join public.contract_delivery_dispatches d on d.proposal_id=x.id order by x.pos loop
  if item.proposal_id is null or item.plan->>'date'<>day::text or item.revision is distinct from (expected_versions->>item.proposal_id::text)::integer then raise exception 'O itinerário mudou. Atualize a tela.';end if;
  if not public.contract_ready_for_operations(item.proposal_id) then raise exception 'Contrato aguarda assinatura.';end if;
  if exists(select from public.equipment_events e where e.proposal_id=item.proposal_id and e.kind='entrega') then raise exception 'Retire as entregas concluídas antes de ordenar.';end if;
  index:=index+1;
  update public.contract_delivery_dispatches set route_position=index,revision=revision+1 where proposal_id=item.proposal_id;
 end loop;
end $$;
revoke all on function public.reorder_delivery_itinerary(date,uuid[],jsonb) from public,anon;
grant execute on function public.reorder_delivery_itinerary(date,uuid[],jsonb) to authenticated;
-- Uploaded PDFs skip the in-app signature stage. Do not fabricate signatures.
create or replace function public.register_contract_period(target uuid,first_day date,last_day date) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 perform 1 from public.residual_contracts where proposal_id=target for update;
 if not found or first_day is null or last_day is null or last_day<first_day then raise exception 'Confira as datas de vigência.';end if;
 if not exists(select from public.residual_contracts where proposal_id=target and not requires_signature) and (select count(*) from public.contract_signatures where proposal_id=target)<>2 then raise exception 'Registre as assinaturas antes da vigência.';end if;
 update public.residual_contracts set starts_on=first_day,ends_on=last_day where proposal_id=target and starts_on is null;
 if not found then raise exception 'Vigência já registrada.';end if;
end $$;

create or replace function public.contract_signature_receipt(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select electronic_receipt from public.contract_signatures where proposal_id=target and party='cliente' and not public.has_role(auth.uid(),'client') and (public.has_app_permission('proposals') or public.has_app_permission('operations'))
$$;
create function public.request_contract_signature(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 update public.residual_contracts set requires_signature=true where proposal_id=target;
 if not found then raise exception 'Contrato não encontrado.';end if;
end $$;
revoke all on function public.request_contract_signature(uuid) from public,anon;
grant execute on function public.request_contract_signature(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.manage_client_signature(target uuid, revoke_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare token text; code text;
begin
  if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege; end if;
  perform 1 from public.residual_contracts where proposal_id=target for update;
  if not found or exists(select from public.contract_signatures where proposal_id=target and party='cliente') then raise exception 'Contrato indisponível para assinatura.'; end if;
  delete from public.contract_invites where proposal_id=target;
  if revoke_only then return null; end if;
  update public.residual_contracts set requires_signature=true where proposal_id=target;
  token:=replace(gen_random_uuid()::text,'-','');
  code:=upper(left(replace(gen_random_uuid()::text,'-',''),12));
  insert into public.contract_invites values(target,sha256(convert_to(token,'UTF8')),sha256(convert_to(code,'UTF8')),auth.uid(),now()+interval '7 days');
  return jsonb_build_object('token',token,'code',code);
end $function$;
CREATE OR REPLACE FUNCTION public.client_contract_session(access_token text, access_code text, signed_name text DEFAULT NULL::text, accepted_hash text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare invite public.contract_invites; doc public.residual_contracts; fingerprint text;
  receipt jsonb; attachment public.contract_documents; instant timestamptz:=clock_timestamp(); consent constant text:='Li este contrato e concordo em assiná-lo como representante da contratante.';
begin
  if length(access_token)<>32 or length(access_code)<>12 then raise exception 'Link ou código inválido ou expirado.'; end if;
  select r.* into doc from public.residual_contracts r join public.contract_invites i using(proposal_id)
  where i.token_hash=sha256(convert_to(access_token,'UTF8')) and i.code_hash=sha256(convert_to(upper(access_code),'UTF8')) and i.expires_at>now() for update of r;
  select * into invite from public.contract_invites where proposal_id=doc.proposal_id and expires_at>now()
    and token_hash=sha256(convert_to(access_token,'UTF8')) and code_hash=sha256(convert_to(upper(access_code),'UTF8'));
  if not found then raise exception 'Link ou código inválido ou expirado.'; end if;
  select * into attachment from public.contract_documents where contract_id=doc.proposal_id;
  fingerprint:=encode(sha256(convert_to(case when doc.document_kind='attached' then jsonb_build_array(doc.number,attachment.sha256)::text else jsonb_build_array(doc.number,doc.body)::text end,'UTF8')),'hex');
  select electronic_receipt into receipt from public.contract_signatures where proposal_id=doc.proposal_id and party='cliente';
  if found and receipt is null then raise exception 'A assinatura do cliente já foi registrada.'; end if;
  if signed_name is not null then
    if accepted_hash is distinct from fingerprint or length(trim(signed_name)) not between 3 and 180 or signed_name ~ '[[:cntrl:]]' then raise exception 'Confira o nome e a versão do contrato.'; end if;
    if receipt is null then
      receipt:=jsonb_build_object('signer',trim(signed_name),'at',instant,'hash',fingerprint,'consent',consent,'method','Link individual e código de acesso','id',gen_random_uuid(),'document_sha256',attachment.sha256,'document_name',attachment.name);
      insert into public.contract_signatures(proposal_id,party,signer,signed_on,recorded_at,electronic_receipt)
      values(doc.proposal_id,'cliente',trim(signed_name),(instant at time zone 'America/Sao_Paulo')::date,instant,receipt);
      insert into public.notifications(user_id,type,title,body)
      select distinct recipient,'contract_signed','Cliente assinou o contrato '||doc.number,'Assinatura recebida de '||trim(signed_name)||'.'
      from (select doc.creator recipient union select invite.requested_by union select user_id from public.user_roles where role='admin') a
      where not public.has_role(recipient,'client');
    elsif receipt->>'signer' <> trim(signed_name) then raise exception 'Contrato já assinado.'; end if;
  end if;
  return jsonb_build_object('number',doc.number,'body',doc.body,'hash',fingerprint,'receipt',receipt,'consent',consent,'attachment',case when attachment.contract_id is not null then jsonb_build_object('path',attachment.path,'name',attachment.name,'sha256',attachment.sha256) end);
end $function$;
CREATE OR REPLACE FUNCTION public.undo_unsigned_contract(target uuid, issued_at timestamp with time zone, expected_number text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege; end if;
  perform 1 from public.commercial_sources where id=target for update;
  perform 1 from public.residual_contracts where proposal_id=target and created_at=issued_at and number=expected_number for update;
  if not found then raise exception 'A emissão mudou. Atualize a lista de contratos.'; end if;
  if exists(select from public.contract_signatures where proposal_id=target)
    or exists(select from public.residual_contracts where proposal_id=target and starts_on is not null) then
    raise exception 'Já existe assinatura ou vigência registrada neste contrato.';
  end if;
  if exists(select from public.contract_delivery_dispatches where proposal_id=target) then raise exception 'A entrega já foi validada pelo Operacional.';end if;
  delete from public.residual_contracts where proposal_id=target;
  delete from public.commercial_sources where id=target and proposal_id is null;
end $function$
;
CREATE OR REPLACE FUNCTION public.revise_unsigned_contract(target uuid, contract_number text, document text, expected_number text, expected_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not public.has_app_permission('proposals') or public.has_role(auth.uid(),'client') then raise insufficient_privilege;end if;
 perform 1 from public.residual_contracts where proposal_id=target and number=expected_number and body=expected_body for update;
 if not found then raise exception 'Contrato alterado. Reabra para conferir a versão atual.';end if;
 if exists(select from public.residual_contracts where proposal_id=target and document_kind='attached') then raise exception 'O documento anexado é preservado no formato original.';end if;
 if exists(select from public.contract_signatures where proposal_id=target) then raise exception 'Já existe assinatura registrada neste contrato.';end if;
 if nullif(trim(contract_number),'') is null or length(contract_number)>80 or length(trim(document)) not between 100 and 100000 then raise exception 'Confira número e texto do contrato.';end if;
 update public.residual_contracts set number=trim(contract_number),body=document where proposal_id=target;
end $function$
;
notify pgrst,'reload schema';
commit;
