BEGIN;
ALTER TABLE public.enterprise_finance_accounts
 ADD COLUMN payable_plan_id uuid,
 ADD COLUMN payable_part integer,
 ADD COLUMN payable_parts integer,
 ADD CONSTRAINT payable_plan_shape CHECK (
  (payable_plan_id IS NULL AND payable_part IS NULL AND payable_parts IS NULL) OR
  (payable_plan_id IS NOT NULL AND payable_part IS NOT NULL AND payable_parts IS NOT NULL
   AND payable_parts BETWEEN 2 AND 120 AND payable_part BETWEEN 1 AND payable_parts
   AND kind='payable' AND credit_card_id IS NULL AND recurrence_id IS NULL)
 );
CREATE UNIQUE INDEX payable_plan_part ON public.enterprise_finance_accounts(payable_plan_id,payable_part)
 WHERE payable_plan_id IS NOT NULL;
CREATE FUNCTION public.create_payable_installments(payload jsonb,parts integer,request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cents bigint; first_day date; day date; i integer; value bigint; aid uuid; first_id uuid;
 existing public.enterprise_finance_accounts; existing_count integer;
BEGIN
 IF NOT coalesce(public.can_access_sensitive_finance(),false) OR auth.uid() IS NULL THEN
  RAISE EXCEPTION 'Acesso não autorizado.' USING ERRCODE='42501'; END IF;
 cents:=(payload->>'amount_cents')::bigint; first_day:=(payload->>'due_on')::date;
 IF request_id IS NULL OR parts IS NULL OR parts NOT BETWEEN 2 AND 120
  OR cents IS NULL OR cents<parts OR cents>1000000000000 OR first_day IS NULL
  OR nullif(trim(payload->>'description'),'') IS NULL THEN
  RAISE EXCEPTION 'Confira descrição, valor total, parcelas e primeiro vencimento.'; END IF;
 -- Uma repetição da mesma requisição não duplica o parcelamento.
 PERFORM pg_advisory_xact_lock(hashtextextended(request_id::text,0));
 SELECT count(*) INTO existing_count FROM public.enterprise_finance_accounts WHERE payable_plan_id=request_id;
 IF existing_count NOT IN (0,parts) THEN RAISE EXCEPTION 'Parcelamento existente mudou. Atualize a lista.'; END IF;
 FOR i IN 1..parts LOOP
  day:=((date_trunc('month',first_day)::date+make_interval(months=>i-1))::date
    + (least(extract(day from first_day)::integer,
       extract(day from (date_trunc('month',first_day)+make_interval(months=>i)-interval '1 day'))::integer)-1));
  value:=cents/parts+CASE WHEN i<=cents%parts THEN 1 ELSE 0 END;
  IF existing_count>0 THEN
   SELECT * INTO existing FROM public.enterprise_finance_accounts WHERE payable_plan_id=request_id AND payable_part=i;
   IF NOT FOUND OR existing.created_by IS DISTINCT FROM auth.uid() OR existing.payable_parts<>parts
    OR existing.amount_cents<>value OR existing.due_on<>day
    OR existing.description IS DISTINCT FROM trim(payload->>'description')
    OR existing.counterparty IS DISTINCT FROM coalesce(payload->>'counterparty','')
    OR existing.category IS DISTINCT FROM coalesce(payload->>'category','')
    OR existing.notes IS DISTINCT FROM coalesce(payload->>'notes','')
    OR existing.cost_center_id IS DISTINCT FROM nullif(payload->>'cost_center_id','')::uuid
    OR existing.bank_account_id IS DISTINCT FROM nullif(payload->>'bank_account_id','')::uuid THEN
    RAISE EXCEPTION 'A requisição já foi usada para outro parcelamento.'; END IF;
   aid:=existing.id;
  ELSE
   INSERT INTO public.enterprise_finance_accounts(kind,description,counterparty,category,amount_cents,due_on,
      notes,cost_center_id,bank_account_id,payable_plan_id,payable_part,payable_parts,created_by)
   VALUES('payable',trim(payload->>'description'),coalesce(payload->>'counterparty',''),
      coalesce(payload->>'category',''),value,day,coalesce(payload->>'notes',''),
      nullif(payload->>'cost_center_id','')::uuid,nullif(payload->>'bank_account_id','')::uuid,request_id,i,parts,auth.uid())
   RETURNING id INTO aid;
  END IF;
  IF i=1 THEN first_id:=aid; END IF;
 END LOOP;
 RETURN first_id;
END $$;
REVOKE ALL ON FUNCTION public.create_payable_installments(jsonb,integer,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.create_payable_installments(jsonb,integer,uuid) TO authenticated;
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
VALUES('20261201130000','payable_installment_plans',ARRAY['Atomic installment payables with exact cents and idempotency'])
ON CONFLICT(version) DO NOTHING;
NOTIFY pgrst,'reload schema';
COMMIT;
