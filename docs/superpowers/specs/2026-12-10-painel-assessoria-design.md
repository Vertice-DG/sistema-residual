# Painel da assessoria: tela inicial do sistema

Data: 2026-12-10 · Status: aprovado na conversa

## Intenção

Ao entrar no sistema da Residual, a equipe vê na hora o que exige atenção na
assessoria ambiental dos clientes e o resultado do ano. Hoje só a Petrocoque
tem dados, mas a tela precisa suportar vários clientes. O uso principal é no
**celular**.

**Tudo é clicável.** Cada número, barra ou linha leva à informação na tela onde
ela mora: Assessoria → relatório daquele cliente → Lançamentos, já filtrado
pelo que foi tocado.

## Metas

- O painel é a primeira tela depois do login, para quem tem a permissão `advisory`.
- Bloco de alertas no topo: CADRIs vencidos, CADRIs que vencem em até 60 dias e
  limites anuais acima de 80%.
- Resultado do ano: total destinado em toneladas, número de retiradas e meses
  com registro, barras por mês, uso do limite do CADRI por resíduo e retiradas
  por destino.
- Seletor de cliente: "Todos" junta os alertas de todos os clientes. Com um
  cliente só, a tela já abre nele.
- "Painel" entra como primeiro item do menu.

## Fora do escopo

- Editar dados pelo painel.
- Mudar os dados salvos: as normalizações valem só para a exibição.
- Painel para o perfil Cliente (portal).
- Telas antigas herdadas, como `/dashboard`, que ficam como estão.

## O que seria fracasso

- Ficar ruim no celular: estourar a largura, ter alvo de toque pequeno ou exigir zoom.
- Somar kg com ton sem converter.
- Um clique cair numa tela sem o filtro correspondente.

## Restrições encontradas nos dados

- As unidades estão misturadas (70 lançamentos em kg, 51 em ton e 1 sem unidade).
  Os totais vão em toneladas, com kg ÷ 1000. Os lançamentos sem unidade ou com
  outra unidade ficam fora da soma, e um aviso informa quantos são.
- Os destinos estão escritos de jeitos diferentes ("Nova Amb" e "Nova
  Ambiental"). A exibição agrupa por um nome normalizado (prefixo canônico) e
  mostra o nome mais completo.
- O vencimento do CADRI está no catálogo do relatório, às vezes como texto
  `dd/mm/aaaa` e às vezes como data ISO. É preciso ler os dois formatos.
- O limite anual existe em 22 de 32 itens do catálogo. O uso é a soma dos
  lançamentos do item (`catalog_key`) convertida para a unidade do limite.

## Abordagens consideradas

1. **Rota nova `/painel`, com a lógica pura em `src/lib/advisory-dashboard.ts`**
   (escolhida). Não mexe no `/dashboard` herdado da Jacoby, é testável e o
   `HOME_PATH` passa a apontar para ela.
2. Reaproveitar o `/dashboard` existente. Descartada: é da base Jacoby
   (documentos e boletins) e misturaria os dois mundos.
3. Painel como aba dentro do relatório. Descartada: a pessoa pediu que ele
   seja a tela inicial do sistema.

## Navegação (os cliques)

`/assessoria` ganha filtros na URL, lidos pela aba Lançamentos:
`relatorio`, `mes` (1–12), `residuo` (catalog_key ou nome), `destino` (nome
normalizado) e `alerta` (`cadri-vencido`, `cadri-vencendo`, `limite`).
Quando há um filtro ativo, aparece um chip "Filtrando por … ✕" que o limpa.
Tocar num mês do gráfico só muda `mes`.

## O que fica para quem constrói

O visual segue o sistema atual (tokens do `styles.css` e Plus Jakarta Sans),
pensado primeiro para 390px de largura. Os gráficos são feitos com elementos
HTML, sem biblioteca nova.
