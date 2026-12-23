# Memória de cálculo — design (curto)

**Intenção:** registrar, por cliente, cada coleta com local, data, resíduo e MTR e calcular o valor: valor por kg × peso + frete = total geral. Fluxo novo e independente, sem ligação com contrato, proposta ou financeiro por enquanto.

**Objetivos:** aba "Memória de cálculo" abaixo de Operacional; cadastro, edição, exclusão e lista com filtro por cliente, busca (local, resíduo, MTR) e soma do total filtrado.
**Não objetivos agora:** PDF, vínculo com contrato/proposta, lançamento no financeiro.
**Anti-objetivo:** colaborador sem o acesso ver valores.

**Abordagens:** (1) tabela no banco com histórico — escolhida, porque o registro do MTR e das coletas é o objetivo; (2) calculadora sem salvar — descartada, perde o histórico.

**Decisões do usuário:** cliente obrigatório (lista de Clientes da Residual); valores digitados à mão; nada vai para o financeiro; vínculo com contrato/proposta só no futuro.
**Decisões minhas (corrigíveis):** capacidade do equipamento é só informativa (número + m³/litros/toneladas); peso em kg ou t, convertido para kg; acesso próprio "Memória de cálculo" na tela de usuários; coluna `proposal_id` opcional já criada e oculta para o vínculo futuro; exclusão definitiva com confirmação.

## Revisão: duas etapas (decisão do usuário)
- Acesso **Coleta** (`calculation_memory`, ex.: Beto) preenche até o peso e nunca vê valores; para ele a coleta salva está concluída. Pode corrigir/excluir enquanto não houver valores.
- Acesso **Valores** (`calculation_values`, ex.: Iasmin) vê tudo, preenche valor por kg e frete; coletas sem valores ficam "Pendentes de valores".
- Cada coleta nova notifica (sino + celular) **somente quem tem o acesso Valores marcado explicitamente**; ao valorar, o aviso é marcado como lido.
- Valores ficam em tabela separada (`calculation_memory_values`), invisível para quem só tem Coleta; totais na view `calculation_memory_totals`.
- Revisão final: valores e PDF mensal são **exclusivos dos administradores**. `calculation_values` virou apenas a escolha do administrador de receber os avisos ("Receber avisos de coletas para valorar"); a Iasmin é administradora.
- PDF do mês por cliente no papel timbrado da Residual, só com coletas concluídas (pendentes são avisadas e ficam de fora).
