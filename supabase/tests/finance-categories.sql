-- Executar dentro de uma transação revertida, sob uma sessão administradora autenticada.
DO $$
DECLARE category_name text:='Homologação categoria '||gen_random_uuid()::text;
 bad_name text:='Falha categoria '||gen_random_uuid()::text;
 aid uuid; category_id uuid; payload jsonb; rejected boolean:=false;
BEGIN
 payload:=jsonb_build_object('description','Teste temporário de categoria','category',category_name,'amount_cents',100,'due_on',current_date);
 aid:=public.save_payable_with_category(payload,category_color=>'#7c3aed');
 SELECT id INTO category_id FROM public.finance_categories WHERE name=category_name AND color='#7c3aed';
 IF category_id IS NULL OR NOT EXISTS(SELECT FROM public.enterprise_finance_accounts a WHERE a.id=aid AND a.category=category_name) THEN
  RAISE EXCEPTION 'Categoria e despesa não foram salvas juntas'; END IF;
 PERFORM public.save_payable_with_category(payload||jsonb_build_object('category','  '||upper(category_name)||'  '),category_color=>'#dc2626');
 IF (SELECT count(*) FROM public.finance_categories WHERE lower(trim(name))=lower(category_name))<>1
 OR (SELECT color FROM public.finance_categories WHERE id=category_id)<>'#7c3aed' THEN
  RAISE EXCEPTION 'Categoria duplicada ou cor existente sobrescrita'; END IF;
 BEGIN PERFORM public.save_payable_with_category(payload||jsonb_build_object('description','','category',bad_name));
 EXCEPTION WHEN check_violation THEN rejected:=true; END;
 IF NOT rejected OR EXISTS(SELECT FROM public.finance_categories WHERE name=bad_name) THEN
  RAISE EXCEPTION 'Falha ao salvar despesa deixou categoria órfã'; END IF;
 UPDATE public.finance_categories SET active=false WHERE id=category_id;
 rejected:=false;
 BEGIN PERFORM public.save_payable_with_category(payload);
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Categoria desativada aceita em nova despesa'; END IF;
 UPDATE public.finance_categories SET active=true WHERE id=category_id;
 PERFORM public.save_payable_with_category(payload,parts=>3,request_id=>gen_random_uuid(),category_color=>'#7c3aed');
 PERFORM public.save_payable_with_category(payload,repeat_options=>jsonb_build_object('enabled',true,'frequency','monthly','end_on',(current_date+interval '2 months')::date));
END $$;
