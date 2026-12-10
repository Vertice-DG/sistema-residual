# Painel da assessoria: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ao entrar no sistema, quem tem acesso à Assessoria cai num painel
mobile-first com alertas de CADRI e o resultado do ano. Cada elemento leva aos
Lançamentos do cliente, já filtrados.

**Architecture:** A lógica pura fica em `src/lib/advisory-dashboard.ts`
(conversão de unidades, datas, destinos, alertas, agregações e o filtro que a
aba Lançamentos aplica). A rota nova `/painel` renderiza essa lógica. A página
`/assessoria` ganha filtros na URL. `HOME_PATH` e o menu passam a apontar para
`/painel`.

**Tech Stack:** React 19 + TanStack Router/Query, Supabase, Tailwind v4 (tokens em `src/styles.css`), testes com `node --test` e `typescript.transpileModule`.

**Spec:** `docs/superpowers/specs/2026-12-10-painel-assessoria-design.md`

## Global Constraints

- Mobile-first: precisa funcionar em 390px sem rolagem horizontal da página, com alvos de toque de pelo menos 44px de altura.
- Totais em toneladas: `kg ÷ 1000`, `ton`/`t` = 1. Qualquer outra unidade, ou unidade vazia, fica fora da soma e é contada em `excludedCount`.
- Alertas: CADRI vencido (vencimento < hoje), vencendo (0–60 dias) e limite ≥ 80%.
- Normalizações só na exibição. Nada é gravado.
- Sem dependência nova: os gráficos são feitos com elementos HTML.
- `src/lib/advisory-dashboard.ts` não pode importar nada com alias `@/`, porque os testes carregam o arquivo transpilado via data-URL. Tipos podem vir de `./advisory` com `import type`.
- Textos em português do Brasil.

## Review Focus

- Relatório sem catálogo ou sem lançamentos: o painel mostra o estado vazio, sem quebrar e sem `NaN`. Teste na Task 1.
- Vencimento do CADRI como `"31/10/2026"`, ISO `"2029-11-06T00:00:00"`, `"-"` ou `null`: só as datas válidas geram alerta. Teste na Task 1.
- Lançamento excluído (`deleted_at`) nunca entra em total, alerta ou filtro. Teste na Task 1.
- O mesmo CADRI repetido em vários itens do catálogo gera um alerta só por número de CADRI. Teste na Task 1.
- Filtro na URL com valor que não existe (`mes=13`, resíduo desconhecido): a aba Lançamentos ignora o filtro inválido e mostra o chip só para os válidos. Teste na Task 2.

---

### Task 1: Lógica do painel

**Files:**
- Create: `src/lib/advisory-dashboard.ts`
- Test: `tests/advisory-dashboard.test.mjs` (mesmo carregador de `tests/advisory.test.mjs`)

**Interfaces:**
- Produces:
  - `toTons(weight: CellValue, unit: CellValue): number | null`
  - `parseCadriDate(value: CellValue): string | null`, que retorna `"aaaa-mm-dd"`
  - `destinationKey(name: CellValue): string`: minúsculas, sem acento, cortado na primeira palavra com ≥3 letras (`"Nova Amb"` e `"Nova Ambiental"` → `"nova"`). Se a primeira palavra tiver menos de 3 letras, usa as duas primeiras.
  - `type DashboardInput = { report: AdvisoryReport; clientName: string; entries: AdvisoryEntry[] }`
  - `type AlertKind = "cadri-vencido" | "cadri-vencendo" | "limite"`
  - `type DashboardAlert = { kind: AlertKind; reportId: string; clientName: string; label: string; detail: string; catalogKeys: string[]; days?: number; percent?: number }`
  - `buildDashboard(inputs: DashboardInput[], today: string): { alerts: DashboardAlert[]; totalTons: number; entryCount: number; monthsWithEntries: number; excludedCount: number; months: { month: number; tons: number; count: number }[]; limits: { reportId: string; clientName: string; catalogKey: string; residue: string; used: number; limit: number; unit: string; percent: number }[]; destinations: { key: string; label: string; count: number; tons: number }[] }`
    - `months` sempre tem 12 itens. `limits` é ordenado por `percent` decrescente. `destinations` é ordenado por `count` decrescente, e o `label` é o nome mais longo do grupo.
    - O uso do limite soma os lançamentos com aquele `catalog_key`, convertidos para a unidade do limite (ton↔kg).
  - `type EntryFilter = { mes?: number; residuo?: string; destino?: string; alerta?: AlertKind }`
  - `matchesEntryFilter(entry: AdvisoryEntry, report: AdvisoryReport, filter: EntryFilter, today: string): boolean`. `residuo` compara com `catalog_key` ou com o nome do resíduo. `destino` compara com `destinationKey`. `alerta` vale para lançamentos cujo item do catálogo está naquele estado.

- [ ] **Step 1: Write the failing tests** em `tests/advisory-dashboard.test.mjs`
  - `toTons`: `(1500,"kg")→1.5`, `(2.45,"ton")→2.45`, `(2," T ")→2`, `(5,"litro")→null`, `(5,null)→null`, `("-","kg")→null`.
  - `parseCadriDate`: `"31/10/2026"→"2026-10-31"`, `"2029-11-06T00:00:00"→"2029-11-06"`, `"-"→null`, `null→null`.
  - `destinationKey("Nova Amb") === destinationKey("Nova Ambiental")` e `destinationKey("Metalum") !== destinationKey("Metropolitana")`.
  - `buildDashboard` com `today="2026-12-10"` e um catálogo com 3 itens: A (CADRI 1, vence `"29/04/2026"`, limite 200 ton), B (o mesmo CADRI 1), C (CADRI 2, vence `"2027-01-20T00:00:00"`, limite 20 ton). Os lançamentos são A 1500 kg, C 17 ton, C 1 ton excluído e um sem unidade. Assertivas:
    - exatamente 1 alerta `cadri-vencido` com `catalogKeys` contendo A e B;
    - 1 `cadri-vencendo` com `days: 41`;
    - 1 `limite` para C com `percent: 85`;
    - `totalTons === 18.5`, `excludedCount === 1` e `entryCount === 3` (conta todos os ativos);
    - `months.length === 12`.
  - `buildDashboard([], today)` devolve zeros, `months` com 12 zeros e listas vazias.
  - `matchesEntryFilter`: `{mes:3}`, `{destino:"nova"}`, `{alerta:"cadri-vencido"}`, e lançamento excluído sempre `false`.

- [ ] **Step 2: Run** `node --test tests/advisory-dashboard.test.mjs`. Expected: FAIL (arquivo inexistente).
- [ ] **Step 3: Implement** as funções acima em `src/lib/advisory-dashboard.ts`.
- [ ] **Step 4: Run** `node --test tests/advisory-dashboard.test.mjs`. Expected: tudo PASS.
- [ ] **Step 5: Commit** `git add src/lib/advisory-dashboard.ts tests/advisory-dashboard.test.mjs && git commit -m "Adiciona cálculos do painel da assessoria"`

### Task 2: Filtros na URL da Assessoria

**Files:**
- Modify: `src/routes/_app/assessoria.tsx` (`validateSearch`, `AdvisoryPage` e `ReportPanel`)
- Modify: `src/lib/advisory-dashboard.ts`, adicionando `parseEntryFilter`
- Test: `tests/advisory-dashboard.test.mjs`

**Interfaces:**
- Consumes: `EntryFilter`, `matchesEntryFilter` (Task 1)
- Produces:
  - `parseEntryFilter(search: Record<string, unknown>): EntryFilter`. Aceita `mes` de 1 a 12 (número ou texto numérico), `residuo` e `destino` como texto não vazio com até 200 caracteres, e `alerta` entre os 3 tipos. O resto é descartado.
  - A URL `/assessoria?relatorio=<id>&mes=&residuo=&destino=&alerta=` abre a aba Lançamentos já filtrada.

- [ ] **Step 1: Failing test**: `parseEntryFilter({mes:"13", alerta:"x", residuo:"Madeira"})` deepEqual `{residuo:"Madeira"}`, e `parseEntryFilter({mes:"3"})` deepEqual `{mes:3}`.
- [ ] **Step 2: Run** `node --test tests/advisory-dashboard.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement**:
  - `parseEntryFilter`.
  - `validateSearch` devolve `{ relatorio, ...parseEntryFilter(search) }`.
  - Em `ReportPanel`, o mês inicial vem de `filter.mes ?? 12`.
  - Com `residuo`, `destino` ou `alerta` presente, a lista mostra os lançamentos de todos os meses que passam em `matchesEntryFilter`.
  - Acima da lista aparece um chip "Filtrando por {descrição} ✕". O ✕ navega removendo `mes`, `residuo`, `destino` e `alerta`.
  - Trocar de mês na `MonthBar` atualiza `mes` na URL e mantém os outros filtros.
  - "Voltar para assessorias" limpa todos os filtros.
- [ ] **Step 4: Run** `node --test tests/advisory-dashboard.test.mjs && npx tsc --noEmit`. Expected: PASS, sem erros em `assessoria.tsx`.
- [ ] **Step 5: Commit** `"Permite abrir lançamentos da assessoria já filtrados"`

### Task 3: Tela `/painel`

**Files:**
- Create: `src/routes/_app/painel.tsx`
- Modify: `src/hooks/use-advisory.ts`, adicionando `useAdvisoryDashboard`

**Interfaces:**
- Consumes: `buildDashboard`, `DashboardAlert` (Task 1), URL de filtros (Task 2) e `useAdvisoryReports`
- Produces: rota `/painel` com search `{ cliente?: string }` (client_id)
  - `useAdvisoryDashboard(items: ReportListItem[])`: usa `useQueries` com as mesmas `queryKey` de `useAdvisoryReport` e `useAdvisoryEntries` (cache compartilhado) e devolve `{ inputs: DashboardInput[]; isPending; error; refetch }`.

- [ ] **Step 1: Implement** `useAdvisoryDashboard`. Usa só o relatório mais recente (maior `year`) de cada `client_id`.
- [ ] **Step 2: Implement** `painel.tsx`. Para quem não tem `advisory` ou é cliente, faz `<Navigate to={DOCUMENTS_PATH}/>`. Ordem dos blocos:
  1. Saudação com o primeiro nome de `profile.full_name` e o ano.
  2. Chips de cliente: `Todos` + um por cliente. Com 1 cliente, os chips ficam ocultos.
  3. "Precisa de atenção": uma linha por alerta, ordenada vencido → vencendo → limite. Leva a `/assessoria?relatorio&alerta` (e `residuo` quando é 1 item). Sem alertas, aparece uma linha "Tudo em dia".
  4. Total em toneladas, retiradas e meses com registro, além do aviso "N lançamentos sem unidade em kg/ton ficaram fora da soma" quando houver.
  5. Barras dos 12 meses: altura proporcional às toneladas, toque → `mes`. Em "Todos" com mais de um cliente, o toque é desativado e aparece a dica "escolha um cliente".
  6. Limite por resíduo: barra, `used/limit unit` e %, toque → `residuo`.
  7. Destinos: toque → `destino`.
  Estados de carregamento, erro (com "Tentar novamente") e vazio ("Nenhuma assessoria cadastrada"). Visual com tokens do sistema. Usa `text-destructive` para vencido e `text-warning` para vencendo/≥80%.
- [ ] **Step 3: Verify** no navegador, em `/painel`, com 390×844 e 1440×900:
  - sem rolagem horizontal (`document.documentElement.scrollWidth === innerWidth`);
  - um toque em alerta, mês, limite e destino abre os Lançamentos filtrados;
  - modo escuro legível.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx eslint src/routes/_app/painel.tsx src/hooks/use-advisory.ts`. Expected: sem erros.
- [ ] **Step 5: Commit** `"Adiciona painel da assessoria"`

### Task 4: Painel como tela inicial e no menu

**Files:**
- Modify: `src/lib/app-mode.ts` (`HOME_PATH` e `isAllowedInternalPath`)
- Modify: `src/components/AppShell.tsx` (lista de navegação do `DOCUMENTS_ONLY`)
- Modify: `src/routes/_app.tsx` (bloqueio do `/painel` sem permissão)

- [ ] **Step 1: Implement**:
  - `export const PAINEL_PATH = "/painel" as const`.
  - `HOME_PATH = DOCUMENTS_ONLY ? PAINEL_PATH : "/dashboard"`.
  - `isAllowedInternalPath` aceita `PAINEL_PATH`.
  - O menu ganha `{ to: PAINEL_PATH, label: "Painel", icon: LayoutDashboard, permission: "advisory" }` como primeiro item.
  - Em `_app.tsx`, `/painel` sem `advisory` ou para cliente redireciona para `DOCUMENTS_PATH`.
- [ ] **Step 2: Verify** no navegador:
  - abrir `/` leva a `/painel`;
  - "Painel" aparece no topo do menu e fica ativo;
  - o logo do menu leva ao painel.
- [ ] **Step 3: Run** `npm test` e `npx tsc --noEmit`. Expected: só as 2 falhas que já existiam (acessos do Financeiro, Juliana/Reinan).
- [ ] **Step 4: Commit** `"Abre o sistema pelo painel da assessoria"`
