import JSZip from "jszip";
import {
  FIELD_KEYS,
  FIELD_LABELS,
  MONTHS,
  type AdvisoryEntry,
  type AdvisoryReport,
} from "./advisory";
import {
  deriveReports,
  quantityLabel,
  unitFactor,
  type DerivedRow,
  type ReportPeriod,
  type ReportSettings,
} from "./advisory-derived-reports";

const escape = (value: unknown) =>
  String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(
      /[<>&"']/g,
      (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!,
    );
const col = (i: number): string =>
  i > 26
    ? col(Math.floor((i - 1) / 26)) + String.fromCharCode(65 + ((i - 1) % 26))
    : String.fromCharCode(64 + i);
type Value = string | number | null | { formula: string; value: number };
type Sheet = {
  name: string;
  widths: number[];
  rows: string[];
  merges: string[];
  repeat: number;
  landscape: boolean;
  paper: number;
};
export async function buildAdvisoryWorkbook(
  template: ArrayBuffer | Uint8Array,
  model: "inventory" | "sustainability",
  report: AdvisoryReport,
  entries: AdvisoryEntry[],
  settings: ReportSettings,
  period: ReportPeriod,
  today: string,
) {
  const data = deriveReports(report, entries, settings, period);
  if (!data.entries.length) throw Error("Não há lançamentos no período escolhido.");
  const zip = await JSZip.loadAsync(template);
  const styleSheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  const style = (row: number) => {
    const match = styleSheet.match(new RegExp(`<(?:\\w+:)?c\\b[^>]*r="A${row}"[^>]*s="(\\d+)"`));
    if (!match) throw Error("Modelo de relatório inválido.");
    return Number(match[1]);
  };
  const styles = {
    title: style(1),
    subtitle: style(2),
    label: style(3),
    header: style(4),
    text: style(5),
    number: style(6),
    group: style(7),
    total: style(8),
    note: style(9),
  };
  const make = (name: string, widths: number[], repeat = 4, paper = 9): Sheet => ({
    name,
    widths,
    rows: [],
    merges: [],
    repeat,
    landscape: true,
    paper,
  });
  const add = (
    sheet: Sheet,
    values: Record<number, Value>,
    styleId = styles.text,
    height = 24,
    overrides: Record<number, number> = {},
  ) => {
    const row = sheet.rows.length + 1;
    const cells = Object.entries(values)
      .map(([column, value]) => {
        const at = `${col(+column)}${row}`,
          s = overrides[+column] ?? styleId;
        if (value === null) return `<c r="${at}" s="${s}"/>`;
        if (typeof value === "number") {
          if (!Number.isFinite(value)) throw Error("Valor numérico inválido.");
          return `<c r="${at}" s="${s}"><v>${value}</v></c>`;
        }
        if (typeof value === "object")
          return `<c r="${at}" s="${s}"><f>${escape(value.formula)}</f><v>${value.value}</v></c>`;
        // Texto literal, inclusive =,+,-,@: nunca executa fórmulas vindas do usuário.
        return `<c r="${at}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
      })
      .join("");
    sheet.rows.push(`<row r="${row}" ht="${height}" customHeight="1">${cells}</row>`);
    return row;
  };
  const merged = (sheet: Sheet, row: number, a: number, b: number) => {
    if (b > a) sheet.merges.push(`${col(a)}${row}:${col(b)}${row}`);
  };
  const periodText = `${MONTHS[period.from - 1]} a ${MONTHS[period.to - 1]} de ${report.year}`;
  const base = make(
    "Base de cálculo",
    [24, 14, 16, 20, 22, 22, 35, 25, 16, 13, 20, 18, 18, 20, 16, 14],
  );
  add(base, { 1: "Base de cálculo das retiradas" }, styles.title, 28);
  merged(base, 1, 1, 16);
  add(base, { 1: `${settings.company} — ${periodText}` }, styles.subtitle, 24);
  merged(base, 2, 1, 16);
  add(
    base,
    {
      1: `Fonte: lançamentos atuais da Assessoria. Planilha de origem: ${report.source_name ?? "cadastro no sistema"}. Os acumulados não entram na soma das retiradas.`,
    },
    styles.subtitle,
    30,
  );
  merged(base, 3, 1, 16);
  add(
    base,
    Object.fromEntries(
      [...FIELD_KEYS.map((k) => FIELD_LABELS[k]), "Peso convertido (t)", "Fator para t", "Mês"].map(
        (v, i) => [i + 1, v],
      ),
    ),
    styles.header,
    32,
  );
  const rowById = new Map<string, number>();
  for (const entry of data.entries) {
    const row = base.rows.length + 1,
      factor = unitFactor(entry.fields.unit),
      weight = entry.fields.weight;
    const valid =
      typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && factor !== null;
    const values: Record<number, Value> = Object.fromEntries(
      FIELD_KEYS.map((key, i) => [i + 1, entry.fields[key]]),
    );
    // Códigos são texto, preservando zeros iniciais e evitando notação científica.
    for (const i of [2, 5, 6]) if (values[i] != null) values[i] = String(values[i]);
    values[14] = valid ? { formula: `I${row}*O${row}`, value: weight * factor } : "Sem conversão";
    values[15] = factor;
    values[16] = MONTHS[entry.month - 1];
    add(
      base,
      values,
      styles.text,
      Math.max(30, Math.min(120, 14 * Math.ceil(String(entry.fields.mtr ?? "").length / 25))),
      {
        9: styles.number,
        11: styles.number,
        12: styles.number,
        13: styles.number,
        14: styles.number,
        15: styles.number,
      },
    );
    rowById.set(entry.id, row);
  }
  const quantity = (row: DerivedRow): Value =>
    row.tonnes === null
      ? quantityLabel(row)
      : {
          formula:
            row.entries.length === 1
              ? `'Base de cálculo'!N${rowById.get(row.entries[0].id)}`
              : `SUM(${row.entries.map((e) => `'Base de cálculo'!N${rowById.get(e.id)}`).join(",")})`,
          value: row.tonnes,
        };
  let output: Sheet;
  if (model === "inventory") {
    output = make(
      "Inventário",
      [7, 10, 14, 13, 9, 9, 9, 9, 9, 9, 9, 11, 11, 17, 20, 11, 23, 20],
      8,
      8,
    );
    add(output, { 1: "CETESB", 5: "INVENTÁRIO DE EMPREENDIMENTO — RESÍDUOS" }, styles.title, 32);
    merged(output, 1, 1, 4);
    merged(output, 1, 5, 18);
    add(
      output,
      {
        1: `Período: ${periodText}`,
        15: `Cadastro na CETESB: ${settings.cetesb || "Não informado"}`,
      },
      styles.subtitle,
      26,
    );
    merged(output, 2, 1, 14);
    merged(output, 2, 15, 18);
    for (const [label, value] of [
      ["Nome/Razão social", settings.company],
      ["Endereço", settings.address],
      ["Município", settings.city],
    ]) {
      const row = add(output, { 1: label, 5: value || "Não informado" }, styles.text, 24, {
        1: styles.label,
      });
      merged(output, row, 1, 4);
      merged(output, row, 5, 18);
    }
    add(
      output,
      {
        1: `Preenchimento: ${today.split("-").reverse().join("/")} | Quantidades com unidade conhecida convertidas para toneladas. Quantidades sem unidade permanecem separadas.`,
      },
      styles.subtitle,
      30,
    );
    merged(output, 6, 1, 18);
    add(
      output,
      {
        1: "Nº",
        2: "Código de resíduo",
        3: "CADRI",
        5: "DESCRIÇÃO / ORIGEM DO RESÍDUO",
        12: "Classe",
        13: "Estado físico",
        14: "Quantidade máxima aprovada",
        15: "Quantidade transferida (t)",
        16: "Código de destino",
        17: "Local de destinação",
        18: "Acondicionamento",
      },
      styles.header,
      34,
    );
    merged(output, 7, 3, 4);
    merged(output, 7, 5, 11);
    add(output, { 1: "Ordem", 3: "Número", 4: "Validade" }, styles.header, 20);
    merged(output, 8, 5, 11);
    for (const [index, r] of data.rows.entries()) {
      const row = add(
        output,
        {
          1: index + 1,
          2: r.classification.waste_code || "Não informado",
          3: r.cadri || "Não informado",
          4: r.expiry || "Não informada",
          5: r.description,
          12: r.classification.waste_class || "Não informada",
          13: r.classification.physical_state || "Não informado",
          14: r.annualLimit || "Não informada",
          15: quantity(r),
          16: r.classification.destination_code || "Não informado",
          17: r.destination,
          18: r.classification.packaging || "Não informado",
        },
        styles.text,
        Math.max(44, Math.ceil(r.description.length / 80) * 15),
        { 15: styles.number },
      );
      merged(output, row, 5, 11);
    }
    const end = output.rows.length;
    const totalRow = add(
      output,
      {
        1: data.incomplete ? "TOTAL PARCIAL COM UNIDADE CONHECIDA (t)" : "TOTAL TRANSFERIDO (t)",
        15: { formula: `SUM(O9:O${end})`, value: data.tonnes },
      },
      styles.total,
      30,
    );
    merged(output, totalRow, 1, 14);
  } else {
    output = make("Sustentabilidade", [12, 12, 12, 12, 12, 12, 12, 12, 23, 28]);
    add(output, { 1: "RELATÓRIO DE SUSTENTABILIDADE" }, styles.title, 32);
    merged(output, 1, 1, 10);
    add(output, { 1: `${settings.company} — ${periodText}` }, styles.subtitle, 26);
    merged(output, 2, 1, 10);
    add(
      output,
      {
        1: "DESCRIÇÃO / ORIGEM DO RESÍDUO",
        8: "Classe",
        9: "Quantidade enviada (t)",
        10: "Local de destinação",
      },
      styles.header,
      32,
    );
    merged(output, 3, 1, 7);
    add(
      output,
      {
        1: "Quantidades com unidade conhecida em toneladas; valores sem unidade são apresentados separadamente.",
      },
      styles.subtitle,
      26,
    );
    merged(output, 4, 1, 10);
    const totals: number[] = [];
    for (const group of data.sustainability) {
      const title = add(
        output,
        { 1: group.treatment.toLocaleUpperCase("pt-BR") },
        styles.group,
        26,
      );
      merged(output, title, 1, 10);
      const first = output.rows.length + 1;
      for (const r of group.rows) {
        const row = add(
          output,
          {
            1: r.description,
            8: r.classification.waste_class || "Não informada",
            9: quantity(r),
            10: r.destination,
          },
          styles.text,
          Math.max(38, Math.ceil(r.description.length / 80) * 15),
          { 9: styles.number },
        );
        merged(output, row, 1, 7);
      }
      const last = output.rows.length;
      const row = add(
        output,
        {
          1: group.incomplete ? "SUBTOTAL COM UNIDADE CONHECIDA (t)" : "TOTAL (t)",
          9: { formula: `SUM(I${first}:I${last})`, value: group.tonnes },
        },
        styles.total,
        26,
      );
      merged(output, row, 1, 8);
      totals.push(row);
    }
    const row = add(
      output,
      {
        1: data.incomplete ? "TOTAL PARCIAL COM UNIDADE CONHECIDA (t)" : "TOTAL GERAL (t)",
        9: { formula: `SUM(${totals.map((r) => `I${r}`).join(",")})`, value: data.tonnes },
      },
      styles.total,
      30,
    );
    merged(output, row, 1, 8);
  }
  const review = make("Conferência", [34, 100], 3);
  add(review, { 1: "Conferência dos dados" }, styles.title, 30);
  merged(review, 1, 1, 2);
  add(review, { 1: settings.company, 2: periodText }, styles.subtitle, 26);
  add(review, { 1: "Item", 2: "Conferência" }, styles.header, 24);
  add(review, { 1: "Lançamentos utilizados", 2: data.entries.length });
  add(
    review,
    {
      1: "Preservação das unidades",
      2: "Pesos e unidades da base não foram corrigidos. kg ÷ 1.000 = t. Valores sem unidade não integram o total em toneladas.",
    },
    styles.text,
    42,
  );
  for (const issue of data.issues)
    add(
      review,
      { 1: "Conferir", 2: issue },
      styles.note,
      Math.max(42, 14 * Math.ceil(issue.length / 95)),
    );
  if (data.missingMonths.length)
    add(
      review,
      {
        1: "Meses sem lançamento",
        2: `${data.missingMonths.map((m) => MONTHS[m - 1]).join(", ")}. Ausência de registro não significa ausência de retirada.`,
      },
      styles.note,
      42,
    );
  if (!data.issues.length && !data.missingMonths.length)
    add(review, { 1: "Preenchimento", 2: "Sem campos pendentes identificados no período." });
  if (data.issues.length || data.missingMonths.length) {
    const row = add(
      output,
      {
        1: "Conferir a aba Conferência: há informações pendentes ou unidades diferentes na base. Os valores originais foram preservados.",
      },
      styles.note,
      34,
    );
    merged(output, row, 1, output.widths.length);
  }
  const sheets = [output, review, base];
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  for (const [i, s] of sheets.entries()) {
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${ns}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${col(s.widths.length)}${s.rows.length}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${s.repeat}" topLeftCell="A${s.repeat + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${s.widths.map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData>${s.rows.join("")}</sheetData>${s.merges.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.3" bottom="0.3" header="0.15" footer="0.15"/><pageSetup paperSize="${s.paper}" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter></worksheet>`,
    );
  }
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${sheets.map((s, i) => `<definedName name="_xlnm.Print_Area" localSheetId="${i}">'${s.name}'!$A$1:$${col(s.widths.length)}$${s.rows.length}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${s.name}'!$1:$${s.repeat}</definedName>`).join("")}</definedNames><calcPr calcMode="autoNoTable" fullCalcOnLoad="1" iterate="1" iterateCount="100" iterateDelta="0.001"/></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>`,
  );
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
  );
  zip.remove("xl/sharedStrings.xml");
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
export async function exportAdvisoryModel(
  model: "inventory" | "sustainability",
  report: AdvisoryReport,
  entries: AdvisoryEntry[],
  settings: ReportSettings,
  period: ReportPeriod,
) {
  const response = await fetch(
    new URL("../assets/reports/advisory-template.xlsx", import.meta.url),
  );
  if (!response.ok) throw Error("Não foi possível carregar o modelo.");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  const bytes = await buildAdvisoryWorkbook(
    await response.arrayBuffer(),
    model,
    report,
    entries,
    settings,
    period,
    today,
  );
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${model === "inventory" ? "Inventario" : "Sustentabilidade"}_${settings.company.replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 70)}_${report.year}_${period.from}-${period.to}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
