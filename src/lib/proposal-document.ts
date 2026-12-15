/** One document model for the editable proposal text and its PDF. */
import { wasteScopeIntro, wasteScopeSections } from "./waste-proposal-scope";
import { priceSets } from "./proposal-billing";
import {
  paymentTerms,
  idleFeeClause,
  wasteServiceDescription,
  standbyClause,
  standbyTitle,
  defaultOperationalResources,
  longDate,
  validUntil,
  proposalCode,
  type ProposalFields,
  type WasteContent,
  type ConsultingContent,
  type PriceItem,
} from "./proposals";
import { money } from "./proposals";

export type ProposalTextBinding =
  | {
      kind: "content";
      field: "equipment" | "operational_resources" | "payment_terms" | "price_note" | "extra_notes";
    }
  | { kind: "scope"; id: string; field: "title" | "text" }
  | { kind: "deliverables" };
export type ProposalText = {
  id: string;
  value: string;
  original: string;
  customized: boolean;
  binding?: ProposalTextBinding;
};
export type ProposalDocumentBlock =
  | { kind: "paragraph"; text: ProposalText; size?: number; muted?: boolean; gap?: number }
  | { kind: "heading" | "subheading"; text: ProposalText; numbered: boolean }
  | { kind: "bullets"; text: ProposalText }
  | {
      kind: "table";
      id: string;
      title?: ProposalText;
      columns: { label: string; w: number; align?: "left" | "right" }[];
      rows: string[][];
    }
  | { kind: "investment"; value: number | null };

function bindingFor(id: string): ProposalTextBinding | undefined {
  const fields = {
    "waste.equipment": "equipment",
    "waste.resources": "operational_resources",
    "waste.payment": "payment_terms",
    "price.note": "price_note",
    notes: "extra_notes",
  } as const;
  if (id in fields) return { kind: "content", field: fields[id as keyof typeof fields] };
  if (id === "consulting.deliverables") return { kind: "deliverables" };
  const scope = /^consulting\.scope\.(.+)\.(title|body)$/.exec(id);
  if (scope) return { kind: "scope", id: scope[1], field: scope[2] === "title" ? "title" : "text" };
}

export function proposalText(p: ProposalFields, id: string, original: string): ProposalText {
  const binding = bindingFor(id);
  if (binding?.kind === "content")
    original = (p.content as unknown as Record<string, string>)[binding.field] ?? original;
  if (binding?.kind === "scope")
    original =
      (p.content as ConsultingContent).scope.find((s) => s.id === binding.id)?.[binding.field] ??
      original;
  if (binding?.kind === "deliverables")
    original = (p.content as ConsultingContent).deliverables.join("\n");
  const override = binding ? undefined : p.content.text_overrides?.[id];
  return {
    id,
    original,
    binding,
    value: typeof override === "string" ? override : original,
    customized: typeof override === "string",
  };
}

/** Keep editable data in its existing field, so billing and the form stay in sync. */
export function editProposalText(
  p: ProposalFields,
  text: ProposalText,
  value: string,
): ProposalFields {
  const binding = text.binding;
  if (binding?.kind === "content")
    return { ...p, content: { ...p.content, [binding.field]: value } };
  if (binding?.kind === "deliverables")
    return {
      ...p,
      content: { ...(p.content as ConsultingContent), deliverables: value.split("\n") },
    };
  if (binding?.kind === "scope") {
    const content = p.content as ConsultingContent;
    return {
      ...p,
      content: {
        ...content,
        scope: content.scope.map((item) =>
          item.id === binding.id ? { ...item, [binding.field]: value } : item,
        ),
      },
    };
  }
  return {
    ...p,
    content: { ...p.content, text_overrides: { ...p.content.text_overrides, [text.id]: value } },
  };
}

export function resetProposalText(p: ProposalFields, id: string): ProposalFields {
  const overrides = { ...p.content.text_overrides };
  delete overrides[id];
  return { ...p, content: { ...p.content, text_overrides: overrides } };
}

export function proposalClosing(p: ProposalFields) {
  return {
    greeting: proposalText(p, "greeting", "Prezados,"),
    thanks: proposalText(
      p,
      "closing.thanks",
      "Agradecemos a oportunidade e nos colocamos à disposição para esclarecer eventuais dúvidas.",
    ),
    regards: proposalText(p, "closing.regards", "Atenciosamente,"),
    acceptance: proposalText(
      p,
      "closing.acceptance",
      `Declaramos estar de acordo com as condições da proposta ${proposalCode(p)}.`,
    ),
  };
}

export function proposalDocument(p: ProposalFields): ProposalDocumentBlock[] {
  const blocks: ProposalDocumentBlock[] = [];
  const CONTENT_W = 1;
  const MUTED = "muted";
  const paragraph = (
    id: string,
    value: string,
    options: { size?: number; c?: string; gap?: number } = {},
  ) => {
    blocks.push({
      kind: "paragraph",
      text: proposalText(p, id, value),
      size: options.size,
      muted: options.c === MUTED,
      gap: options.gap,
    });
  };
  const heading = (id: string, value: string) => {
    blocks.push({ kind: "heading", text: proposalText(p, id, value), numbered: true });
  };
  const subheading = (id: string, value: string) => {
    blocks.push({
      kind: "subheading",
      text: proposalText(p, id, value),
      numbered: !id.startsWith("consulting.responsibilities."),
    });
  };
  const bullets = (id: string, items: string[]) => {
    blocks.push({ kind: "bullets", text: proposalText(p, id, items.join("\n")) });
  };
  const tableBlock = (
    id: string,
    columns: Extract<ProposalDocumentBlock, { kind: "table" }>["columns"],
    rows: string[][],
    options: { title?: string } = {},
  ) => {
    blocks.push({
      kind: "table",
      id,
      columns,
      rows,
      ...(options.title ? { title: proposalText(p, id + ".title", options.title) } : {}),
    });
  };
  if (p.template === "assessoria") renderConsulting(p.content as ConsultingContent);
  else renderWaste(p.content as WasteContent);
  if (p.template !== "assessoria") {
    heading("notes.title", "Observações");
    paragraph("notes", p.content.extra_notes ?? "");
  }
  return blocks;
  function freightRows(items: PriceItem[]) {
    return items.map((i) => [
      i.freightIncluded ? i.description + " (frete incluso)" : i.description,
      i.price == null ? "A combinar" : money(i.price),
      i.price == null ? "" : `por ${i.unit}`,
      i.minimum,
    ]);
  }
  function renderFreights(items: PriceItem[] = []) {
    if (!items.length) return;
    tableBlock(
      "freights",
      [
        { label: "Frete", w: CONTENT_W * 0.42 },
        { label: "Valor", w: CONTENT_W * 0.2, align: "right" as const },
        { label: "Unidade", w: CONTENT_W * 0.14 },
        { label: "Faturamento mínimo", w: CONTENT_W * 0.24 },
      ],
      freightRows(items),
      { title: "Fretes" },
    );
  }

  function renderWaste(c: WasteContent) {
    paragraph(
      "waste.introduction",
      `Atendendo à sua solicitação, temos a satisfação de submeter à sua apreciação nossa proposta para execução dos serviços de ${wasteServiceDescription(c, p.template)}`,
    );

    const only = c.charge_mode === "standby";
    if (only) {
      heading("waste.scope.title", "Escopo dos serviços");
      paragraph(
        "waste.standby.scope",
        "Disponibilização de carreta no local indicado pelo cliente. A diária se aplica a cada dia em que a carreta permanecer parada, sem movimentação.",
      );
      if (c.site.trim()) paragraph("waste.site", "Local de permanência: " + c.site.trim());
      paragraph("waste.equipment", c.equipment.trim());
      paragraph("waste.resources", c.operational_resources ?? "");
    } else renderWasteScope(c);

    heading("waste.commercial.title", "Condições comerciais");
    if (c.destination_package) {
      const unit = c.groups[0]?.items[0]?.unit ?? "a combinar";
      tableBlock(
        "waste.destination.table",
        [
          { label: "Tipo de resíduo", w: CONTENT_W * 0.46 },
          ...c.groups.map((g) => ({
            label: g.title,
            w: (CONTENT_W * 0.54) / c.groups.length,
            align: "right" as const,
          })),
        ],
        (c.groups[0]?.items ?? []).map((row, i) => [
          row.description,
          ...c.groups.map((g) =>
            g.items[i]?.price == null ? "A combinar" : money(g.items[i].price),
          ),
        ]),
        {
          title:
            "Destinação e frete inclusos · " +
            (unit === "a combinar" ? "unidade a combinar" : "por " + unit),
        },
      );
    }
    if (!only && !c.destination_package)
      paragraph(
        "waste.commercial.introduction",
        "Custo de locação, destinação e frete por coleta.",
        { size: 9, c: MUTED, gap: 3 },
      );
    const cols = [
      { label: "Item", w: CONTENT_W * 0.42 },
      { label: "Valor", w: CONTENT_W * 0.2, align: "right" as const },
      { label: "Unidade", w: CONTENT_W * 0.14 },
      { label: "Faturamento mínimo", w: CONTENT_W * 0.24 },
    ];
    for (const g of only || c.destination_package ? [] : c.groups) {
      const sets = priceSets(
        g.items.filter((i) => i.description.trim() || i.minimum.trim() || i.price != null),
      );
      sets.forEach((items, index) => {
        const title =
          sets.length > 1
            ? [g.title, "Conjunto " + (index + 1)].filter(Boolean).join(" · ")
            : g.title;
        tableBlock(`waste.group.${g.id}.${index}`, cols, freightRows(items), { title });
      });
    }
    if (standbyClause(c)) {
      tableBlock(
        "waste.standby.table",
        [
          { label: "Serviço", w: CONTENT_W * 0.57 },
          { label: "Valor", w: CONTENT_W * 0.26, align: "right" },
          { label: "Unidade", w: CONTENT_W * 0.17 },
        ],
        [[standbyTitle, c.standby_rate == null ? "A combinar" : money(c.standby_rate), "por dia"]],
        { title: "Permanência da carreta" },
      );
    }
    if (only) renderFreights(c.freights);
    paragraph("price.note", c.price_note ?? "");
    const notes: string[] = [];
    const feeClause = idleFeeClause(c.idle_fee);
    if (!only && c.rental_days)
      notes.push(`O período de locação da caçamba é de ${c.rental_days} dias.`);
    if (!only && feeClause) notes.push(feeClause);
    if (!only && c.separate_wastes)
      notes.push(
        "Os resíduos não podem ser misturados: deve haver uma caçamba para cada tipo de resíduo.",
      );
    bullets("waste.commercial.notes", notes);

    heading("waste.payment.title", "Condições de pagamento");
    paragraph("waste.payment", paymentTerms(c));

    heading("validity.title", "Validade");
    paragraph(
      "validity",
      `Esta proposta é válida por ${p.validity_days} dias, até ${longDate(validUntil(p))}.`,
    );
  }

  function renderWasteScope(c: WasteContent) {
    heading("waste.scope.title", "Escopo dos serviços");
    paragraph("waste.scope.introduction", wasteScopeIntro);
    wasteScopeSections.forEach((section, index) => {
      subheading(`waste.scope.${index}.title`, section.title);
      if (section.bullets) bullets(`waste.scope.${index}.body`, section.lines);
      else
        section.lines.forEach((line, lineIndex) =>
          paragraph(`waste.scope.${index}.paragraph.${lineIndex}`, line),
        );
    });

    heading("waste.equipment.title", "Equipamentos e recursos operacionais");
    paragraph("waste.equipment", c.equipment.trim());
    const resources = (c.operational_resources ?? defaultOperationalResources).trim();
    paragraph("waste.resources", resources);

    heading("waste.responsibilities.title", "Responsabilidades do contratante");
    bullets("waste.responsibilities", [
      "Disponibilizar os resíduos devidamente segregados e em condições adequadas para coleta e transporte.",
      "Garantir que o material corresponda à classificação e às características informadas nesta proposta.",
      "Emitir previamente o Manifesto de Transporte de Resíduos (MTR-e), por meio do SIGOR – Módulo MTR, da CETESB, quando aplicável.",
      "Garantir condições adequadas de acesso, circulação e operação dos veículos nas dependências da unidade.",
      "Comunicar previamente qualquer alteração nas características, quantidade ou condições de armazenamento dos resíduos.",
    ]);

    heading("waste.execution.title", "Condições para execução dos serviços");
    paragraph(
      "waste.execution.scheduling",
      "As coletas serão realizadas mediante agendamento prévio, respeitando a antecedência mínima de 24 horas e a disponibilidade operacional.",
    );
    paragraph(
      "waste.execution.documents",
      "No momento da coleta, os resíduos deverão estar acompanhados da documentação ambiental obrigatória, especialmente o MTR-e, emitido antecipadamente pelo contratante no sistema SIGOR, módulo MTR da CETESB, quando aplicável, além de declaração de transporte ou nota fiscal de simples remessa, conforme o caso.",
    );
    paragraph(
      "waste.execution.materials",
      "Os serviços contemplam exclusivamente os resíduos descritos nesta proposta, conforme a classificação informada pelo contratante. Materiais com características diferentes das declaradas, inclusive contaminação ou mistura não prevista, dependerão de avaliação técnica e comercial específica.",
    );
    paragraph(
      "waste.execution.certificate",
      "A destinação será comprovada mediante emissão do respectivo Certificado de Destinação Final (CDF), após a confirmação do recebimento pela unidade receptora.",
    );
  }

  function renderConsulting(c: ConsultingContent) {
    heading("consulting.presentation.title", "Apresentação");
    paragraph(
      "consulting.introduction",
      "Atendendo à sua solicitação, temos a satisfação de submeter à sua apreciação nossa proposta de Assessoria Ambiental.",
    );
    paragraph(
      "consulting.presentation",
      "A Assessoria Ambiental tem a finalidade de apoiar a empresa no acompanhamento e na gestão dos aspectos mais relevantes relacionados ao meio ambiente e à sustentabilidade, adequando o modelo à atividade e à cultura de cada cliente. O serviço envolve visitas periódicas para identificar melhorias, com relatórios e indicadores que permitem reduzir riscos e impactos ambientais.",
    );
    paragraph(
      "consulting.company",
      "A RESIDUAL atua desde 1992 na prestação de serviços de assessoria ambiental em todo o território nacional, com equipe treinada e experiente em gerenciamento de áreas contaminadas e gestão de resíduos e efluentes.",
    );

    heading("consulting.objective.title", "Objetivo");
    paragraph(
      "consulting.objective",
      "Assegurar rastreabilidade, conformidade documental e controle técnico do gerenciamento de resíduos, reduzindo riscos ambientais e apoiando o atendimento às obrigações legais, às licenças, aos CADRIs, às exigências da CETESB e aos procedimentos internos da CONTRATANTE.",
    );

    heading("consulting.scope.title", "Escopo dos serviços");
    c.scope
      .filter((s) => s.enabled)
      .forEach((s, i) => {
        subheading(`consulting.scope.${s.id}.title`, s.title.trim());
        paragraph(`consulting.scope.${s.id}.body`, s.text.trim());
      });

    heading("consulting.methodology.title", "Metodologia de execução");
    bullets("consulting.methodology", [
      "Diagnóstico e implantação: levantamento inicial de resíduos, CADRIs, MTRs, CDFs, prestadores, áreas e controles existentes.",
      "Regularização documental: atualização de cadastros e homologações e identificação de pendências.",
      "Gestão contínua: emissão e acompanhamento de MTRs, remoções, CDFs e movimentações.",
    ]);

    heading("consulting.deliverables.title", "Entregáveis");
    bullets("consulting.deliverables", c.deliverables);

    heading("consulting.emergency.title", "Atendimento emergencial");
    paragraph(
      "consulting.emergency",
      "Disponibilidade para suporte em situações emergenciais relacionadas à geração de resíduos ou a possíveis contaminações, orientando a CONTRATANTE quanto à segregação, acondicionamento, identificação, documentação, transporte e destinação ambientalmente adequada. Mobilizações presenciais extraordinárias ou contratação de terceiros poderão ser objeto de orçamento específico quando não abrangidas pela remuneração contratual.",
    );

    heading("consulting.responsibilities.title", "Responsabilidades");
    subheading("consulting.responsibilities.provider.title", "Da CONTRATADA");
    bullets("consulting.responsibilities.provider", [
      "Disponibilizar equipe tecnicamente capacitada.",
      "Cumprir prazos e manter os controles atualizados.",
      "Preservar a rastreabilidade documental.",
      "Comunicar pendências e não conformidades.",
      "Observar a legislação aplicável e manter sigilo das informações.",
      "Disponibilizar os documentos e relatórios previstos.",
    ]);
    subheading("consulting.responsibilities.customer.title", "Da CONTRATANTE");
    bullets("consulting.responsibilities.customer", [
      "Disponibilizar as informações, os documentos e os dados de geração e movimentação necessários.",
      "Garantir acesso às áreas e informar alterações operacionais relevantes.",
      "Aprovar previamente orçamentos de terceiros.",
      "Analisar e aprovar documentos quando necessário.",
      "Comunicar ocorrências relacionadas aos resíduos.",
    ]);

    heading("consulting.commercial.title", "Proposta comercial");
    blocks.push({ kind: "investment", value: c.monthly_price });
    if (c.price_note?.trim()) {
      renderFreights(c.freights);
      paragraph("price.note", c.price_note.trim());
    }
    bullets("consulting.commercial.terms", [
      `Pagamento: faturamento mensal, com vencimento em ${c.due_days} dias após a emissão da nota fiscal.`,
      `Vigência: ${c.term_months} ${c.term_months === 1 ? "mês" : "meses"}.`,
      `Reajuste: anual, a contar da data-base da proposta ou conforme o contrato, pelo índice ${c.adjustment_index || "IPCA"}.`,
    ]);

    if (!c.price_note?.trim()) renderFreights(c.freights);
    heading("consulting.thirdparties.title", "Serviços e custos de terceiros");
    paragraph(
      "consulting.thirdparties",
      "Não estão incluídos no valor de gerenciamento os custos cobrados por terceiros, tais como taxas de órgãos ambientais, análises laboratoriais, ensaios, laudos, elaboração de licenças, PGRS, transporte, tratamento, reciclagem, coprocessamento, incineração, disposição em aterro, armazenamento temporário, embalagens, equipamentos e serviços emergenciais de terceiros. Quando necessário, a RESIDUAL solicitará cotações e as submeterá à aprovação prévia da CONTRATANTE.",
    );

    if (c.freights?.length)
      paragraph(
        "consulting.freights.notice",
        "Os fretes discriminados nesta proposta seguem os valores acima; demais custos de terceiros dependem de orçamento e aprovação.",
      );
    heading("notes.title", "Observações");
    paragraph("notes", c.extra_notes);

    heading("validity.title", "Validade");
    paragraph(
      "validity",
      `Esta proposta é válida por ${p.validity_days} dias, até ${longDate(validUntil(p))}. Após esse prazo, os valores poderão ser revisados.`,
    );
  }
}

/** Same numbering in the editor and PDF, including proposals with removed titles. */
export function numberedProposalDocument(p: ProposalFields) {
  let section = p.template === "assessoria" ? 1 : 0;
  let sub = 0;
  const blocks = proposalDocument(p);
  const optionalTitles: Record<string, string> = {
    "notes.title": "notes",
    "waste.payment.title": "waste.payment",
    "consulting.deliverables.title": "consulting.deliverables",
  };
  return blocks.map((block) => {
    let number = "";
    const optionalBody = "text" in block ? optionalTitles[block.text.id] : undefined;
    const binding = "text" in block ? block.text.binding : undefined;
    const emptyScope =
      binding?.kind === "scope" &&
      !(p.content as ConsultingContent).scope.find((s) => s.id === binding.id)?.title.trim();
    const omit =
      !!emptyScope ||
      (!!optionalBody &&
        !blocks.some((b) => "text" in b && b.text.id === optionalBody && b.text.value.trim()));
    if (block.kind === "heading" && !omit && block.text.value.trim()) {
      section += 1;
      sub = 0;
      number = `${section}.`;
    }
    if (block.kind === "subheading" && !omit && block.numbered && block.text.value.trim()) {
      sub += 1;
      number = `${section}.${sub}${block.text.id.startsWith("consulting.scope.") ? "." : ""}`;
    }
    return { ...block, number, omit };
  });
}
