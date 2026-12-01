BEGIN;
CREATE OR REPLACE FUNCTION public.save_payable_with_category(payload jsonb,target_id uuid DEFAULT NULL,
 expected_updated_at timestamptz DEFAULT NULL,repeat_options jsonb DEFAULT '{}',
 parts integer DEFAULT NULL,request_id uuid DEFAULT NULL,category_color text DEFAULT '#16a34a')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE category public.finance_categories; old_category text; category_name text:=trim(coalesce(payload->>'category','')); result_id uuid; settlement_day date; recorded_day date;
BEGIN
 IF NOT coalesce(public.can_access_sensitive_finance(),false) OR auth.uid() IS NULL THEN
  RAISE EXCEPTION 'Acesso não autorizado.' USING ERRCODE='42501'; END IF;
 IF category_name<>'' THEN
  IF length(category_name)>120 OR category_color IS NULL OR category_color !~ '^#[0-9a-fA-F]{6}$' THEN
   RAISE EXCEPTION 'Confira o nome e a cor da categoria.'; END IF;
  INSERT INTO public.finance_categories(name,color,created_by) VALUES(category_name,category_color,auth.uid()) ON CONFLICT DO NOTHING;
  SELECT * INTO category FROM public.finance_categories WHERE lower(trim(name))=lower(category_name) FOR SHARE;
  IF NOT category.active THEN
   SELECT a.category INTO old_category FROM public.enterprise_finance_accounts a WHERE a.id=target_id;
   IF old_category IS DISTINCT FROM category.name THEN RAISE EXCEPTION 'Escolha uma categoria ativa.'; END IF;
  END IF;
  payload:=payload||jsonb_build_object('category',category.name);
 END IF;
 IF parts IS NOT NULL THEN
  IF target_id IS NOT NULL OR coalesce((repeat_options->>'enabled')::boolean,false) THEN
   RAISE EXCEPTION 'Parcelamento não pode ser combinado com repetição ou edição.'; END IF;
  result_id:=public.create_payable_installments(payload,parts,request_id);
 ELSE
  result_id:=public.save_inline_payable(payload,target_id,expected_updated_at,repeat_options);
 END IF;
 IF target_id IS NULL AND nullif(payload->>'settled_on','') IS NOT NULL THEN
  settlement_day:=(payload->>'settled_on')::date;
  IF settlement_day>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
   RAISE EXCEPTION 'O pagamento não pode ter data futura.'; END IF;
  SELECT a.settled_on INTO recorded_day FROM public.enterprise_finance_accounts a WHERE a.id=result_id FOR UPDATE;
  IF recorded_day IS NOT NULL AND recorded_day IS DISTINCT FROM settlement_day THEN
   RAISE EXCEPTION 'Esta parcela já tem outra data de pagamento. Atualize antes de continuar.'; END IF;
  UPDATE public.enterprise_finance_accounts SET settled_on=settlement_day WHERE id=result_id AND settled_on IS NULL;
 END IF;
 RETURN result_id;
END $$;

INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261201150000','initial_payable_settlement',ARRAY['Optional initial settlement in the atomic payable save; only first occurrence or installment']) ON CONFLICT(version) DO NOTHING;
NOTIFY pgrst,'reload schema';
COMMIT;
