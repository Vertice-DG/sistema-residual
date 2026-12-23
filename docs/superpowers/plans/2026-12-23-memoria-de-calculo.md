# Memória de cálculo — plano

**Spec:** docs/superpowers/specs/2026-12-23-memoria-de-calculo-design.md

1. `src/lib/calculation-memory.ts`: `calculateMemory({weight, weightUnit:"kg"|"t", pricePerKg, freight}) -> {weightKg, residueTotal, total}` (centavos arredondados) + `parseDecimal("1.234,56")`. Teste `tests/calculation-memory.test.mjs` primeiro (RED→GREEN).
2. Migration `20261223120000_calculation_memories.sql`: tabela `calculation_memories` com totais gerados no banco, RLS por `has_app_permission('calculation_memory')` sem perfil cliente; função `calculation_memory_clients()` (id, nome) para quem tem o acesso.
3. Tela `src/routes/_app/memoria-de-calculo.tsx` (formulário com totais ao vivo, lista, filtro, busca, editar/excluir) + item no menu abaixo de Operacional + opção na tela de usuários.
4. Verificar: testes, tsc, tela no navegador (desktop e celular).
