# Seguir pela proposta · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma proposta aprovada pode virar vínculo ativo, com cobranças, sem contrato assinado.

**Architecture:** Novo tipo de registro em `residual_contracts` (`document_kind='proposal'`, `requires_signature=false`) criado por uma função `follow_by_proposal`. O motor de cobrança fixa (`contract_billing_rules` + `generate_fixed_contract_receipts`), a conferência de cobrança (`receipt_contract_sources`) e o status (`contract_register`) já respeitam `requires_signature=false`, então não mudam.

**Tech Stack:** Postgres/Supabase (plpgsql, RLS), React 19 + TanStack Query, Tailwind, `node --test`.

**Spec:** docs/superpowers/specs/2026-12-23-seguir-pela-proposta-design.md

## Global Constraints

- Nunca registrar assinatura inexistente.
- Etiqueta visível: "Por proposta · sem contrato assinado".
- Botão: "Seguir sem contrato (vale a proposta)".
- Número do registro: `"Proposta " || código da proposta` (ex.: "Proposta RESD 170/26").
- Cobrança fixa: mesmo formato/validação do `billing` de `create_independent_contract` (`mode='fixed'`, `frequency` once|monthly, `amount_cents`, `first_due`, `method` Boleto|Transferência).
- Migração começa com `begin;` e termina com `commit;`; aplicar em produção só com aprovação.

## Review Focus

- Proposta não aprovada ou já com contrato → recusada com mensagem clara.
- Clique duplo / reenvio → não cria dois registros nem duplica parcelas.
- Primeiro vencimento fora da vigência → erro do motor, nada gravado.
- Colaborador sem acesso de Propostas → recusado.
- Início futuro → aparece como "Início futuro", vira ativo na data.

---

### Task 1: Função no banco

**Files:** Create `supabase/migrations/20261223190000_follow_by_proposal.sql`

**Interfaces:**
- Produces: `public.follow_by_proposal(target uuid, first_day date, last_day date, billing jsonb default null) returns void`.

- [ ] Simulação (rollback) que falha antes: chamar a função inexistente.
- [ ] Migração: troca o check `residual_contracts_document_kind_check` para incluir `'proposal'`; cria a função (permissão de `issue_residual_contract`; proposta `aprovada` com `for update`; se já existe registro `proposal` com mesmas datas e regra → retorna; se existe qualquer contrato → erro "Esta proposta já tem contrato."; datas válidas; valida `billing` como `create_independent_contract`; insere com `body` gerado no servidor citando o código e a data de aprovação; grava regra e chama `generate_fixed_contract_receipts`); `grant execute` a authenticated.
- [ ] Simulação com rollback, como admin: proposta aprovada → status `ativo` em `contract_register`; repetir não duplica; cobrança mensal gera N parcelas; vencimento fora da vigência falha; segunda chamada em proposta com contrato falha; usuário sem Propostas recusado; proposta some de `contract_proposal_queue` e entra em `receipt_contract_sources` quando sem regra fixa.

### Task 2: Datas sugeridas

**Files:** Create `src/lib/follow-by-proposal.ts`, Test `tests/follow-by-proposal.test.mjs`

**Interfaces:** Produces `suggestedEnd(start: string, termMonths: number | null): string` (AAAA-MM-DD; início + meses − 1 dia; sem prazo → início + 12 meses − 1 dia).

- [ ] Testes: `suggestedEnd("2026-12-23", 12) === "2027-12-22"`, `suggestedEnd("2026-01-31", 1) === "2026-02-27"` (fim de mês: dia anterior ao mesmo dia do mês seguinte, limitado ao último dia), `suggestedEnd("2026-12-23", null) === "2027-12-22"`.
- [ ] Ver falhar, implementar, ver passar.

### Task 3: Telas

**Files:** Create `src/components/contracts/FollowByProposal.tsx`; Modify `src/routes/_app/contratos.tsx` (QueueSection e ContractListItem), `src/components/contracts/contract-status.ts` (tipo), `src/components/contracts/ContractDetails.tsx` (etapas), `src/components/contracts/SignatureControl.tsx` (texto).

- [ ] `FollowByProposal({ id, context, onDone })`: botão outline "Seguir sem contrato (vale a proposta)"; diálogo com início (hoje), fim (`suggestedEnd`), seleção "Por execução / kg / troca / retirada" ou "Valor fixo acordado" com os campos do contrato independente; chama `follow_by_proposal`; invalida `contract-register` e `receivables`.
- [ ] Na fila de propostas aprovadas, o botão fica ao lado de "Gerar contrato".
- [ ] `document_kind` aceita `"proposal"`; na lista e no detalhe aparece a etiqueta; etapas "Proposta aprovada · Sem assinatura · Vigência · Em vigor"; bloco de assinatura explica que segue pela proposta.
- [ ] `tsc`, testes, prettier, build.
