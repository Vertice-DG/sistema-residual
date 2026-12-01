BEGIN;
CREATE TABLE public.finance_categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 color text NOT NULL DEFAULT '#16a34a' CHECK(color ~ '^#[0-9a-fA-F]{6}$'),
 active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX finance_categories_name ON public.finance_categories(lower(trim(name)));
ALTER TABLE public.finance_categories ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.finance_categories TO authenticated;
GRANT ALL ON public.finance_categories TO service_role;
CREATE POLICY finance_categories_read ON public.finance_categories FOR SELECT TO authenticated USING(public.can_access_sensitive_finance());
CREATE POLICY finance_categories_insert ON public.finance_categories FOR INSERT TO authenticated WITH CHECK(public.can_access_sensitive_finance() AND created_by=auth.uid());
CREATE POLICY finance_categories_update ON public.finance_categories FOR UPDATE TO authenticated USING(public.can_access_sensitive_finance()) WITH CHECK(public.can_access_sensitive_finance());
CREATE TRIGGER finance_categories_updated BEFORE UPDATE ON public.finance_categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- Preservar as categorias anteriormente escritas nas despesas como cadastros disponíveis.
INSERT INTO public.finance_categories(name)
 SELECT min(trim(category)) FROM public.enterprise_finance_accounts
 WHERE nullif(trim(category),'') IS NOT NULL AND length(trim(category))<=120
 GROUP BY lower(trim(category)) ON CONFLICT DO NOTHING;
CREATE FUNCTION public.save_payable_with_category(payload jsonb,target_id uuid DEFAULT NULL,
 expected_updated_at timestamptz DEFAULT NULL,repeat_options jsonb DEFAULT '{}',
 parts integer DEFAULT NULL,request_id uuid DEFAULT NULL,category_color text DEFAULT '#16a34a')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE category public.finance_categories; old_category text; category_name text:=trim(coalesce(payload->>'category','')); result_id uuid;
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
 RETURN result_id;
END $$;
REVOKE ALL ON FUNCTION public.save_payable_with_category(jsonb,uuid,timestamptz,jsonb,integer,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.save_payable_with_category(jsonb,uuid,timestamptz,jsonb,integer,uuid,text) TO authenticated;
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
VALUES('20261201140000','finance_categories',ARRAY['Private color categories and atomic category creation with payable save']) ON CONFLICT(version) DO NOTHING;
NOTIFY pgrst,'reload schema';
COMMIT;
