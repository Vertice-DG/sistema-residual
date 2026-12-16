# Manutenção preventiva dos equipamentos

O preventivo pertence a cada unidade física de `company_equipment` ou `dumpsters`.
O catálogo de tipos usado nas propostas não é alterado. O acesso é pelo botão
**Preventivo** no cadastro, ou por **Manutenção preventiva** ao editar um veículo.

## Uso

- Escolher uma sugestão ou adicionar uma manutenção. Óleo e filtro são a primeira
  sugestão para veículos; caçambas têm cuidados estruturais próprios.
- Configurar intervalos por dias, km e/ou horas, conforme o manual do equipamento.
  Não há periodicidade universal preenchida automaticamente.
- Informar a última manutenção conhecida. Ausência de base significa **A configurar**.
- Atualizar km/horas conferidos. Leituras não diminuem, e ausência/defasagem de
  mais de 30 dias impede mostrar **Em dia** quando esse controle é necessário.
- Registrar o serviço: data, leituras, responsável/oficina, custo e observações.
  Os registros preservam o nome e a configuração do plano na data do serviço.
- Anexar múltiplas notas, fotos ou ordens de serviço, inclusive depois do registro.
  São aceitos PDF, JPEG, PNG, WebP e HEIC/HEIF, até 15 MB por arquivo.
- Pausar um plano ou inativar/baixar o equipamento pausa seus avisos. Histórico
  existente impede exclusão física do equipamento.

## Regras de vencimento

O primeiro limite atingido vence. Igualdade com a data/km/horas previstos já é
pendência. Antecedência padrão dos avisos: 7 dias, 500 km e 25 h, editáveis por
plano (não são intervalos de manutenção). Limites conhecidos prevalecem sobre
referências faltantes, e a tela continua indicando as informações a completar.

O cálculo é único: view `equipment_maintenance_status`, com `security_invoker`.
`complete_equipment_maintenance` bloqueia o plano, verifica sua versão e registra
serviço + próxima referência em uma transação. O UUID da operação evita duplicação
em retries. Data futura e regressão da base são rejeitadas. Uma manutenção antiga
não reduz o odômetro/horímetro atual nem transforma uma leitura antiga em recente.

## Acesso e avisos

- Veículos/máquinas: permissão `documents`; caçambas: `dumpsters`.
- Clientes externos são excluídos mesmo se houver papel/permissão extra.
- Histórico é somente leitura para o navegador, criado exclusivamente pela RPC.
- Anexos privados, com vínculo a serviço e plano; URLs assinadas por 5 minutos.
  Policies restritivas impedem que permissões antigas de Storage liberem o bucket.
- Cron `residual-equipment-maintenance`: `0 11 * * *`, equivalente a 8h em São Paulo.
  Um aviso por plano/usuário/dia, apenas para usuários autorizados e não bloqueados.
- A fila push existente envia os avisos. Antes do envio a função verifica novamente
  situação, data e permissão. Ao tocar, abre o preventivo da unidade correta.
- Não transforma custo de manutenção em conta a pagar automaticamente.

## Instalação e verificação

1. Aplicar somente `20261216120000_equipment_preventive_maintenance.sql` ao projeto
   Residual `fjqexkzxvcflhvwsdzhc`, registrando essa versão no histórico de migrations.
2. Atualizar a função `send-push` e publicar o frontend.
3. `npm run typecheck`, `npm test`, `npm run build:cloudflare`.
4. `tests/sql/equipment-maintenance.sql` em base isolada com o schema instalado:
   status por dias/km/horas, leituras, idempotência, versão concorrente, anexos,
   proteção do histórico, RLS e deduplicação/revogação dos avisos. Termina em rollback.
5. Validar no navegador desktop/mobile: configurar, atualizar leitura, registrar,
   anexar vários arquivos, reabrir, acessar por link e configurar uma caçamba.

As sugestões se baseiam nos guias de manutenção/lubrificantes da Mercedes-Benz,
orientações de pneus Michelin e uso de horímetro no manual Vactor. Cada equipamento
precisa ter seus intervalos confirmados no próprio manual.

- https://www.mercedes-benz-trucks.com.br/pecas-e-servicos/pecas/guia-de-lubrificantes
- https://pro.michelin.com.br/blog/articles/como-prolongar-vida-banda-de-rodagem-do-pneu
- https://www.vactor.com/hubfs/6860826/512374_TV_HXX%20manual_r14.pdf
