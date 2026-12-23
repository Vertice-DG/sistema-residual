/**
 * PDF mensal da Memória de cálculo de um cliente, no papel timbrado da Residual:
 * uma linha por coleta valorada do mês e os totais ao final.
 */
import { jsPDF } from "jspdf";
import { BRAND_GREEN, LETTERHEAD, finishLetterheadPages } from "./letterhead";
import { money, shortDate } from "./proposals";
import { monthLabel, type StatementValues } from "./calculation-memory";

export type StatementRow = {
  performed_on: string;
  location: string;
  residue: string;
  mtr_number: string;
  equipment_capacity: number | null;
  capacity_unit: string | null;
  weight_kg: number;
  values: StatementValues;
};
type Totals = { weightKg: number; residueTotal: number; freight: number; total: number };

const LEFT = 19;
const RIGHT = 191;
const INK = "#202d24";
const MUTED = "#52705b";
const RULE = "#d7e3da";
const number = (value: number, max = 3) =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: max });
const brl = (value: number) => money(value).replace(/^R\$\s?/, "");
const perKg = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

// Larguras em mm, somando 172 (área útil do timbrado).
const COLUMNS: { label: string; width: number; align: "left" | "right" }[] = [
  { label: "Data", width: 17, align: "left" },
  { label: "Local", width: 22, align: "left" },
  { label: "Resíduo", width: 24, align: "left" },
  { label: "MTR", width: 26, align: "left" },
  { label: "Peso (kg)", width: 17, align: "right" },
  { label: "R$/kg", width: 14, align: "right" },
  { label: "Resíduo (R$)", width: 18, align: "right" },
  { label: "Frete (R$)", width: 16, align: "right" },
  { label: "Total (R$)", width: 18, align: "right" },
];

export function calculationMemoryPdf(input: {
  clientName: string;
  clientLegalName?: string | null;
  month: string;
  rows: StatementRow[];
  totals: Totals;
}) {
  const doc = new jsPDF({ compress: true });
  let y = LETTERHEAD.contentTop;
  const period = monthLabel(input.month);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(BRAND_GREEN);
  doc.text("Memória de cálculo", LEFT, y + 4);
  y += 14;

  const field = (label: string, value: string, x: number, width: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(BRAND_GREEN);
    doc.text(label, x, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(INK);
    const lines = doc.splitTextToSize(value, width) as string[];
    doc.text(lines, x, y + 5.5);
    return 5.5 + lines.length * 4.6;
  };
  const legal =
    input.clientLegalName && input.clientLegalName !== input.clientName
      ? `\n${input.clientLegalName}`
      : "";
  const used = Math.max(
    field("CLIENTE", input.clientName + legal, LEFT, 110),
    field("PERÍODO", period.charAt(0).toUpperCase() + period.slice(1), 135, RIGHT - 135),
  );
  y += used + 6;

  const header = () => {
    doc.setFillColor("#eef4ef");
    doc.rect(LEFT, y - 4.2, RIGHT - LEFT, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(BRAND_GREEN);
    let x = LEFT;
    for (const c of COLUMNS) {
      doc.text(c.label, c.align === "right" ? x + c.width - 1.2 : x + 1.2, y, { align: c.align });
      x += c.width;
    }
    y += 6;
  };
  header();

  doc.setFontSize(7.6);
  for (const row of input.rows) {
    const residue =
      row.residue +
      (row.equipment_capacity != null
        ? `\nEquip. ${number(row.equipment_capacity)} ${row.capacity_unit ?? ""}`
        : "");
    const cells = [
      shortDate(row.performed_on),
      row.location,
      residue,
      row.mtr_number || "—",
      number(row.weight_kg),
      perKg(row.values.price_per_kg),
      brl(row.values.residue_total),
      brl(row.values.freight),
      brl(row.values.total),
    ];
    doc.setFont("helvetica", "normal");
    const wrapped = cells.map((text, i) =>
      text
        .split("\n")
        .flatMap((part) => doc.splitTextToSize(part, COLUMNS[i].width - 2.4) as string[]),
    );
    const height = Math.max(...wrapped.map((lines) => lines.length)) * 3.4 + 2.6;
    if (y + height > LETTERHEAD.contentBottom - 4) {
      doc.addPage();
      y = LETTERHEAD.contentTop;
      header();
      doc.setFontSize(7.6);
    }
    let x = LEFT;
    wrapped.forEach((lines, i) => {
      const c = COLUMNS[i];
      doc.setFont("helvetica", i === 8 ? "bold" : "normal");
      doc.setTextColor(i === 2 || i === 8 ? INK : "#36443a");
      lines.forEach((line, k) => {
        if (i === 2 && k > 0 && row.equipment_capacity != null && k === lines.length - 1)
          doc.setTextColor(MUTED);
        doc.text(line, c.align === "right" ? x + c.width - 1.2 : x + 1.2, y + k * 3.4, {
          align: c.align,
        });
      });
      x += c.width;
    });
    y += height;
    doc.setDrawColor(RULE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, y - 3.2, RIGHT, y - 3.2);
  }

  // Totais do mês
  const boxHeight = 30;
  if (y + boxHeight > LETTERHEAD.contentBottom) {
    doc.addPage();
    y = LETTERHEAD.contentTop;
  }
  y += 3;
  const boxLeft = 105;
  doc.setFillColor("#eef4ef");
  doc.roundedRect(boxLeft, y, RIGHT - boxLeft, boxHeight, 1.5, 1.5, "F");
  const line = (label: string, value: string, top: number, strong = false) => {
    doc.setFont("helvetica", strong ? "bold" : "normal");
    doc.setFontSize(strong ? 11 : 9);
    doc.setTextColor(strong ? BRAND_GREEN : INK);
    doc.text(label, boxLeft + 4, top);
    doc.text(value, RIGHT - 4, top, { align: "right" });
  };
  line(
    `Peso total · ${input.rows.length} ${input.rows.length === 1 ? "coleta" : "coletas"}`,
    `${number(input.totals.weightKg)} kg`,
    y + 6.5,
  );
  line("Total dos resíduos", money(input.totals.residueTotal), y + 12.5);
  line("Total de fretes", money(input.totals.freight), y + 18.5);
  doc.setDrawColor(BRAND_GREEN);
  doc.setLineWidth(0.3);
  doc.line(boxLeft + 4, y + 21.5, RIGHT - 4, y + 21.5);
  line("Total geral", money(input.totals.total), y + 27, true);

  finishLetterheadPages(
    doc,
    `Memória de cálculo · ${input.clientName} · ${input.month.slice(5)}/${input.month.slice(0, 4)}`,
    {
      left: LEFT,
      right: RIGHT,
      color: MUTED,
    },
  );
  return doc.output("blob");
}
