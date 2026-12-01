-- Requer as migrations e uma sessão de teste autenticada autorizada no fixture.
DO $$
DECLARE payload jsonb:='{"description":"Parcelamento de homologação","amount_cents":10000,"due_on":"2028-01-31"}';
 rid uuid:=gen_random_uuid(); first_id uuid; again uuid; dates date[]; amounts bigint[]; rejected boolean;
BEGIN
 first_id:=public.create_payable_installments(payload,3,rid);
 again:=public.create_payable_installments(payload,3,rid);
 IF first_id IS DISTINCT FROM again THEN RAISE EXCEPTION 'Requisição repetida criou outra primeira parcela'; END IF;
 SELECT array_agg(due_on ORDER BY payable_part),array_agg(amount_cents ORDER BY payable_part)
 INTO dates,amounts FROM public.enterprise_finance_accounts WHERE payable_plan_id=rid;
 IF dates IS DISTINCT FROM ARRAY['2028-01-31','2028-02-29','2028-03-31']::date[] OR amounts IS DISTINCT FROM ARRAY[3334,3333,3333]::bigint[] THEN
  RAISE EXCEPTION 'Valores ou datas incorretos: %, %',dates,amounts; END IF;
 rejected:=false;
 BEGIN PERFORM public.create_payable_installments(payload||'{"amount_cents":10001}',3,rid);
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Mesma requisição aceitou payload diferente'; END IF;
 rejected:=false;
 BEGIN PERFORM public.create_payable_installments(payload,121,gen_random_uuid());
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Quantidade acima do limite foi aceita'; END IF;
 -- Uma falha de validação em uma parcela posterior deve desfazer toda a criação.
 rejected:=false;
 BEGIN PERFORM public.create_payable_installments(payload||'{"description":""}',3,gen_random_uuid());
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Descrição vazia aceita'; END IF;
 IF (SELECT count(*) FROM public.enterprise_finance_accounts WHERE payable_plan_id=rid)<>3 THEN
  RAISE EXCEPTION 'Idempotência falhou'; END IF;
END $$;
