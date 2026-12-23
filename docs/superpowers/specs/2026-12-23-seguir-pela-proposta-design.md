# Seguir pela proposta (sem contrato assinado)

## Intenção

Muitas vezes o cliente aprova a proposta e não assina contrato nenhum; a Residual
trabalha com ele assim mesmo, pelos valores e termos da proposta. Hoje, sem
contrato assinado, o sistema não gera as cobranças e o cliente não aparece como
ativo. O pedido: **gerar as cobranças e mostrar o cliente como ativo só com a
proposta aprovada.**

## Objetivos

- Na proposta aprovada, uma ação "Seguir sem contrato (vale a proposta)".
- Depois dela, o vínculo aparece em Contratos e no painel como **ativo**, com a
  etiqueta "Por proposta · sem contrato assinado".
- Cobranças:
  - serviços medidos (caçamba, resíduo por peso) entram na conferência de
    cobrança, como acontece com contrato assinado;
  - valor fixo (mensal ou único) gera as parcelas em Contas a receber.

## Fora do escopo (agora)

- Trocar depois o "por proposta" por um contrato assinado. Fica como próximo passo;
  por enquanto, quem quiser contrato assinado usa o caminho atual desde o início.
- Qualquer mudança no fluxo de contrato com assinatura.

## Antiobjetivos

- Nunca registrar assinatura que não existiu (nada de marcar como assinado).
- Não confundir na tela "por proposta" com contrato assinado.

## Abordagens consideradas

- **A · Registro "por proposta" no lugar do contrato (escolhida).** Cria o registro
  de contrato do tipo "por proposta", sem exigir assinatura, com o texto da
  proposta. Reaproveita o motor de cobrança e o status de ativo, que já respeitam
  contratos que não exigem assinatura (`requires_signature = false`, hoje usado
  pelos PDFs enviados).
- B · Vigência e cobrança na própria proposta: duplicaria a lógica de cobrança e de
  ativo. Descartada.
- C · Marcar o contrato como assinado: afirmaria assinatura inexistente. Descartada.

## Como fica

### Banco

- `residual_contracts.document_kind` passa a aceitar `'proposal'`.
- Nova função `follow_by_proposal(target uuid, first_day date, last_day date, billing jsonb default null)`:
  - exige o acesso de Propostas (mesma regra de `issue_residual_contract`);
  - proposta precisa estar `aprovada` e sem contrato;
  - grava `residual_contracts` com `document_kind='proposal'`,
    `requires_signature=false`, `number` = código da proposta (ex.: "Proposta 170/2026"),
    `body` = texto da proposta, `starts_on`/`ends_on` informados;
  - `billing` opcional no mesmo formato e com as mesmas validações de
    `create_independent_contract` (fixo, mensal/único, valor, primeiro vencimento,
    Boleto/Transferência); se vier, grava `contract_billing_rules` e chama
    `generate_fixed_contract_receipts`;
  - repetir o mesmo pedido não duplica.
- `contract_register.status` já calcula ativo/agendado/encerrado; nada muda.
- `receipt_contract_sources` já inclui quem não exige assinatura, então os
  serviços medidos entram na conferência de cobrança sem mudança.

### Telas

- Proposta aprovada sem contrato: ao lado de "Gerar contrato", o botão
  "Seguir sem contrato (vale a proposta)". Abre um diálogo com: início, fim da
  vigência (sugerido pelo prazo em meses da proposta) e, opcional, "Cobrança de
  valor fixo" (mensal ou única, valor, primeiro vencimento, forma).
- Contratos e painel: etiqueta "Por proposta · sem contrato assinado" nesses
  registros; ações de assinatura/convite não aparecem para eles.

## Decisões deixadas a quem implementa

- Texto exato do diálogo e da etiqueta, respeitando os termos acima.
- Onde exatamente a etiqueta entra em cada lista.
