-- Executar dentro de uma transação revertida, autenticada como administrador.
DO $$
DECLARE payload jsonb; aid uuid; plan uuid:=gen_random_uuid(); rid uuid; paid date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; rejected boolean:=false;
BEGIN
 payload:=jsonb_build_object('description','Homologação baixa inicial','amount_cents',10000,'due_on',paid,'settled_on',paid);
 aid:=public.save_payable_with_category(payload);
 IF (SELECT settled_on FROM public.enterprise_finance_accounts WHERE id=aid) IS DISTINCT FROM paid THEN RAISE EXCEPTION 'Conta avulsa não foi baixada'; END IF;
 aid:=public.save_payable_with_category(payload,parts=>3,request_id=>plan);
 IF (SELECT count(*) FROM public.enterprise_finance_accounts WHERE payable_plan_id=plan AND settled_on=paid)<>1
  OR (SELECT count(*) FROM public.enterprise_finance_accounts WHERE payable_plan_id=plan AND settled_on IS NULL)<>2 THEN
  RAISE EXCEPTION 'Baixa do parcelamento não foi limitada à primeira parcela'; END IF;
 PERFORM public.save_payable_with_category(payload,parts=>3,request_id=>plan);
 IF (SELECT count(*) FROM public.enterprise_finance_accounts WHERE payable_plan_id=plan)<>3 THEN RAISE EXCEPTION 'Reenvio duplicou parcelas'; END IF;
 aid:=public.save_payable_with_category(payload,repeat_options=>jsonb_build_object('enabled',true,'frequency','monthly','end_on',(paid+interval '2 months')::date));
 SELECT recurrence_id INTO rid FROM public.enterprise_finance_accounts WHERE id=aid;
 IF rid IS NULL OR (SELECT count(*) FROM public.enterprise_finance_accounts WHERE recurrence_id=rid AND settled_on IS NOT NULL)<>1
  OR NOT EXISTS(SELECT FROM public.enterprise_finance_accounts WHERE recurrence_id=rid AND settled_on IS NULL) THEN
  RAISE EXCEPTION 'Baixa de recorrência atingiu outras ocorrências'; END IF;
 BEGIN PERFORM public.save_payable_with_category(payload||jsonb_build_object('description','Teste data futura rejeitada','settled_on',paid+1));
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected OR EXISTS(SELECT FROM public.enterprise_finance_accounts WHERE description='Teste data futura rejeitada') THEN
  RAISE EXCEPTION 'Data futura aceita ou deixou conta parcial'; END IF;
END $$;
