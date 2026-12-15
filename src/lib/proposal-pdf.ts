/**
 * PDF das propostas comerciais (A4). Desenhado direto com jsPDF para sair um
 * arquivo leve, com texto selecionável, pronto para enviar pelo WhatsApp.
 *
 * Melhorias em relação ao modelo em Word:
 *  - validade com data calculada ("válida até …");
 *  - preços em tabela (item · valor · unidade · faturamento mínimo);
 *  - numeração de seções contínua e textos revisados;
 *  - campos vazios do cliente (ex.: CNPJ) não aparecem em branco;
 *  - bloco de aceite para o cliente assinar e devolver;
 *  - papel timbrado da Residual e "Página x de y" em todas as páginas.
 */
import { LETTERHEAD, brandFlags, drawBrandLine, finishLetterheadPages } from "@/lib/letterhead";
import {
  RESIDUAL,
  longDate,
  money,
  moneyInWords,
  proposalCode,
  validUntil,
  type ProposalFields,
} from "@/lib/proposals";
import { numberedProposalDocument, proposalClosing } from "@/lib/proposal-document";

type RGB = [number, number, number];
const GREEN: RGB = [46, 125, 50];
const GREEN_DARK: RGB = [27, 94, 32];
const GREEN_SOFT: RGB = [237, 246, 236];
const GREEN_LINE: RGB = [200, 225, 196];
const INK: RGB = [33, 37, 41];
const MUTED: RGB = [110, 117, 125];

const PAGE_W = 210;
const PAGE_H = 297;
const M_LEFT = 20;
const M_RIGHT = 20;
const CONTENT_W = PAGE_W - M_LEFT - M_RIGHT;
const TOP_FIRST = LETTERHEAD.contentTop + 26;
const TOP_NEXT = LETTERHEAD.contentTop + 4;
const BOTTOM = LETTERHEAD.contentBottom;

export async function buildProposalPdf(p: ProposalFields): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const code = proposalCode(p);
  const closing = proposalClosing(p);
  let y = TOP_FIRST;
  let section = 0;

  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style: "normal" | "bold" | "italic", size: number, c: RGB = INK) => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    color(c);
  };
  const lineH = (size: number) => size * 0.3528 * 1.45;

  const newPage = () => {
    doc.addPage();
    y = TOP_NEXT;
  };
  const ensure = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };

  // O jsPDF trata uma linha isolada como a última do parágrafo. Distribuímos
  // os espaços somente nas linhas internas, mesmo quando há quebra de página.
  // O nome da Residual sai em negrito verde (ver drawBrandLine).
  const drawLine = (line: string, x: number, width: number, justify: boolean, flags?: boolean[]) =>
    drawBrandLine(doc, line, x, y, { flags, justify, width });

  /** Parágrafo justificado, com quebra de página linha a linha. */
  const paragraph = (
    text: string,
    opts: {
      size?: number;
      style?: "normal" | "bold" | "italic";
      c?: RGB;
      indent?: number;
      gap?: number;
      justify?: boolean;
    } = {},
  ) => {
    const size = opts.size ?? 10;
    const indent = opts.indent ?? 0;
    const w = CONTENT_W - indent;
    font(opts.style ?? "normal", size, opts.c ?? INK);
    const lh = lineH(size);
    for (const raw of text.split("\n")) {
      const lines: string[] = doc.splitTextToSize(raw, w);
      const flags = brandFlags(lines);
      lines.forEach((line, i) => {
        ensure(lh);
        const last = i === lines.length - 1;
        drawLine(line, M_LEFT + indent, w, opts.justify !== false && !last, flags[i]);
        y += lh;
      });
    }
    y += opts.gap ?? 2.5;
  };

  const heading = (title: string) => {
    font("bold", 11, INK);
    const lines: string[] = doc.splitTextToSize(title.toUpperCase(), CONTENT_W - 7);
    ensure(16 + Math.max(0, lines.length - 1) * lineH(11));
    y += 3;
    section += 1;
    color(GREEN);
    doc.text(`${section}.`, M_LEFT, y);
    color(INK);
    lines.forEach((line, i) => doc.text(line, M_LEFT + 7, y + i * lineH(11)));
    y += 2.2 + Math.max(0, lines.length - 1) * lineH(11);
    stroke(GREEN_LINE);
    doc.setLineWidth(0.3);
    doc.line(M_LEFT, y, M_LEFT + CONTENT_W, y);
    y += 5.5;
    return section;
  };

  const subheading = (title: string) => {
    font("bold", 10, GREEN_DARK);
    const lines: string[] = doc.splitTextToSize(title, CONTENT_W);
    ensure(Math.max(12, lines.length * lineH(10) + 5));
    lines.forEach((line) => {
      doc.text(line, M_LEFT, y);
      y += lineH(10);
    });
    y += 0.5;
  };

  const bullets = (items: string[], size = 10) => {
    const textIndent = 7;
    const width = CONTENT_W - textIndent;
    for (const text of items) {
      font("normal", size);
      const lines: string[] = doc.splitTextToSize(text, width);
      const flags = brandFlags(lines);
      ensure(lineH(size) * Math.min(lines.length, 2));
      fill(GREEN);
      doc.circle(M_LEFT + 4, y - 1.2, 0.8, "F");
      lines.forEach((line, i) => {
        ensure(lineH(size));
        drawLine(line, M_LEFT + textIndent, width, i < lines.length - 1, flags[i]);
        y += lineH(size);
      });
      y += 0.8;
    }
    y += 1.8;
  };

  /** Tabela simples com cabeçalho verde e linhas zebradas. */
  const tableBlock = (
    cols: { label: string; w: number; align?: "left" | "right" }[],
    rows: string[][],
    opts: { title?: string } = {},
  ) => {
    const pad = 2.4;
    const size = 9.2;
    const lh = lineH(size);
    const header = () => {
      fill(GREEN);
      doc.rect(M_LEFT, y, CONTENT_W, 7.5, "F");
      font("bold", 8.2, [255, 255, 255]);
      let x = M_LEFT;
      for (const c of cols) {
        const tx = c.align === "right" ? x + c.w - pad : x + pad;
        doc.text(c.label.toUpperCase(), tx, y + 4.9, {
          align: c.align === "right" ? "right" : "left",
        });
        x += c.w;
      }
      y += 7.5;
    };
    // Tabelas que cabem numa página não são quebradas no meio.
    font("bold", 9.5, GREEN_DARK);
    const titleLines: string[] = opts.title?.trim()
      ? doc.splitTextToSize(opts.title, CONTENT_W - pad * 2)
      : [];
    const titleHeight = titleLines.length ? 7.5 + (titleLines.length - 1) * lineH(9.5) : 0;
    font("normal", size);
    const estimate =
      titleHeight +
      7.5 +
      rows.reduce(
        (sum, row) =>
          sum +
          Math.max(
            ...row.map(
              (text, i) =>
                (doc.splitTextToSize(text || "—", cols[i].w - pad * 2) as string[]).length,
            ),
          ) *
            lh +
          pad * 1.6,
        0,
      );
    if (estimate <= BOTTOM - TOP_NEXT) ensure(estimate);
    if (titleLines.length) {
      ensure(titleHeight + 7.5 + 9);
      fill(GREEN_SOFT);
      doc.rect(M_LEFT, y, CONTENT_W, titleHeight, "F");
      font("bold", 9.5, GREEN_DARK);
      titleLines.forEach((line, i) => doc.text(line, M_LEFT + pad, y + 5 + i * lineH(9.5)));
      y += titleHeight;
    } else ensure(7.5 + 9);
    header();
    rows.forEach((row, r) => {
      font("normal", size);
      const cells = row.map(
        (text, i) => doc.splitTextToSize(text || "—", cols[i].w - pad * 2) as string[],
      );
      const h = Math.max(...cells.map((c) => c.length)) * lh + pad * 1.6;
      if (y + h > BOTTOM) {
        newPage();
        header();
      }
      if (r % 2 === 1) {
        fill([248, 250, 247]);
        doc.rect(M_LEFT, y, CONTENT_W, h, "F");
      }
      let x = M_LEFT;
      cells.forEach((lines, i) => {
        const c = cols[i];
        font(i === 1 ? "bold" : "normal", size, i === 0 || i === 1 ? INK : MUTED);
        lines.forEach((line, li) => {
          const ty = y + pad + lh * li + size * 0.3528 * 0.85;
          doc.text(line, c.align === "right" ? x + c.w - pad : x + pad, ty, {
            align: c.align === "right" ? "right" : "left",
          });
        });
        x += c.w;
      });
      y += h;
      stroke([228, 233, 226]);
      doc.setLineWidth(0.2);
      doc.line(M_LEFT, y, M_LEFT + CONTENT_W, y);
    });
    y += 5;
  };

  const keyValueBox = (rows: [string, string][]) => {
    const shown = rows.filter(([, v]) => v && v.trim());
    const labelW = 30;
    const size = 9.6;
    const lh = lineH(size) + 0.6;
    const lines = shown.map(([, v]) => doc.splitTextToSize(v, CONTENT_W - labelW - 8) as string[]);
    const h = lines.reduce((s, l) => s + l.length * lh, 0) + 7;
    ensure(h);
    fill(GREEN_SOFT);
    doc.roundedRect(M_LEFT, y, CONTENT_W, h, 2, 2, "F");
    fill(GREEN);
    doc.rect(M_LEFT, y, 1.4, h, "F");
    let ty = y + 5.6;
    shown.forEach(([label], i) => {
      font("normal", 8.4, MUTED);
      doc.text(label.toUpperCase(), M_LEFT + 5, ty);
      font(i === 0 ? "bold" : "normal", size, INK);
      lines[i].forEach((line, li) => doc.text(line, M_LEFT + 5 + labelW, ty + li * lh));
      ty += lines[i].length * lh;
    });
    y += h + 6;
  };

  /* Título da 1ª página, logo abaixo do cabeçalho do timbrado ------------ */
  const titleTop = LETTERHEAD.contentTop;
  font("bold", 8, MUTED);
  doc.text(
    p.template === "assessoria" ? "PROPOSTA TÉCNICA E COMERCIAL" : "PROPOSTA COMERCIAL",
    M_LEFT,
    titleTop + 2,
  );
  font("bold", 20, GREEN_DARK);
  doc.text(code, M_LEFT, titleTop + 11);
  font("normal", 9.5, INK);
  doc.text(
    [p.issue_city.trim(), longDate(p.issued_on)].filter(Boolean).join(", "),
    PAGE_W - M_RIGHT,
    titleTop + 5,
    { align: "right" },
  );
  font("normal", 8.6, MUTED);
  doc.text(
    `Válida até ${longDate(validUntil(p))} (${p.validity_days} dias)`,
    PAGE_W - M_RIGHT,
    titleTop + 10.5,
    { align: "right" },
  );
  stroke(GREEN);
  doc.setLineWidth(0.8);
  doc.line(M_LEFT, titleTop + 16, PAGE_W - M_RIGHT, titleTop + 16);

  /* Cliente e assunto ------------------------------------------------------ */
  if (p.template === "assessoria") heading("Identificação da contratante");
  keyValueBox([
    ["Cliente", p.client_name],
    ["CNPJ", p.client_cnpj ?? ""],
    ["Cidade", p.client_city ?? ""],
    ["Contato", p.client_contact ?? ""],
    ["Telefone", p.client_phone ?? ""],
    ["E-mail", p.client_email ?? ""],
  ]);
  font("normal", 8.4, MUTED);
  doc.text("ASSUNTO", M_LEFT, y);
  y += lineH(11);
  paragraph(p.subject || "Proposta", { size: 12, style: "bold", c: GREEN_DARK, gap: 4 });
  if (closing.greeting.value.trim()) paragraph(closing.greeting.value, { gap: 1.5 });
  renderDocument();

  /* Aceite e assinaturas --------------------------------------------------- */
  ensure(10 + 26 + 36); // agradecimento, assinaturas e aceite ficam juntos
  if (closing.thanks.value.trim()) paragraph(closing.thanks.value, { gap: 4 });
  if (closing.regards.value.trim()) paragraph(closing.regards.value, { gap: 8.9 });
  font("normal", 8.6, MUTED);
  const acceptanceLines: string[] = closing.acceptance.value.trim()
    ? doc.splitTextToSize(closing.acceptance.value, CONTENT_W - 10)
    : [];
  const acceptanceExtra = Math.max(0, acceptanceLines.length - 1) * 4.4;
  ensure(14 + 36 + acceptanceExtra);
  const colW = (CONTENT_W - 10) / 2;
  RESIDUAL.signers.forEach((s, i) => {
    const x = M_LEFT + i * (colW + 10);
    stroke([150, 160, 150]);
    doc.setLineWidth(0.25);
    doc.line(x, y, x + colW - 10, y);
    font("bold", 9.5);
    doc.text(s.name, x, y + 4.6);
    font("normal", 8.6, MUTED);
    doc.text(s.role, x, y + 8.6);
  });
  y += 14;

  // Aceite do cliente — devolver assinado formaliza a aprovação.
  stroke(GREEN_LINE);
  doc.setLineWidth(0.4);
  doc.roundedRect(M_LEFT, y, CONTENT_W, 34 + acceptanceExtra, 2, 2, "S");
  font("bold", 9.5, GREEN_DARK);
  doc.text("ACEITE DO CLIENTE", M_LEFT + 5, y + 6.5);
  font("normal", 8.6, MUTED);
  acceptanceLines.forEach((line, index) => doc.text(line, M_LEFT + 5, y + 11.5 + index * 4.4));
  const fields = [
    ["Nome", "Cargo"],
    ["Data", "Assinatura"],
  ];
  fields.forEach((pair, row) => {
    pair.forEach((label, col) => {
      const fx = M_LEFT + 5 + col * ((CONTENT_W - 10) / 2 + 2);
      const fy = y + 20 + acceptanceExtra + row * 9;
      stroke([170, 178, 170]);
      doc.setLineWidth(0.2);
      doc.line(fx + 17, fy, fx + (CONTENT_W - 10) / 2 - 4, fy);
      font("normal", 8.6, MUTED);
      doc.text(`${label}:`, fx, fy);
    });
  });
  y += 36;

  /* Timbrado e paginação em todas as páginas ------------------------------ */
  finishLetterheadPages(doc, `Proposta ${code} · ${p.client_name}`, {
    left: M_LEFT,
    right: PAGE_W - M_RIGHT,
    color: "#6E757D",
  });

  return doc.output("blob");

  function renderDocument() {
    for (const block of numberedProposalDocument(p)) {
      if (block.omit) continue;
      if (block.kind === "table") {
        tableBlock(
          block.columns.map((col) => ({ ...col, w: col.w * CONTENT_W })),
          block.rows,
          { title: block.title?.value },
        );
      } else if (block.kind === "investment") {
        ensure(22);
        fill(GREEN_SOFT);
        doc.roundedRect(M_LEFT, y, CONTENT_W, 18, 2, 2, "F");
        font("normal", 8.4, MUTED);
        doc.text("INVESTIMENTO MENSAL", M_LEFT + 5, y + 6.5);
        font("bold", 15, GREEN_DARK);
        doc.text(block.value == null ? "A combinar" : money(block.value), M_LEFT + 5, y + 13.5);
        if (block.value != null) {
          font("italic", 9, MUTED);
          doc.text(`(${moneyInWords(block.value)})`, PAGE_W - M_RIGHT - 5, y + 13.5, {
            align: "right",
            maxWidth: CONTENT_W * 0.55,
          });
        }
        y += 24;
      } else if (block.text.value.trim()) {
        switch (block.kind) {
          case "heading":
            heading(block.text.value);
            break;
          case "subheading":
            subheading([block.number, block.text.value].filter(Boolean).join("  "));
            break;
          case "paragraph":
            paragraph(block.text.value, {
              size: block.size,
              c: block.muted ? MUTED : INK,
              gap: block.gap,
            });
            break;
          case "bullets":
            bullets(
              block.text.value
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean),
            );
            break;
        }
      }
    }
  }
}
