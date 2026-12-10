// Leitura da planilha original importada: formata cada célula pelo formato
// salvo do Excel e descobre a estrutura (título, cabeçalho, dados, totais)
// para a tela exibir a planilha alinhada, sem alterar nenhum valor guardado.
export type SheetCell = { value: string | number | null; type: string; format: string };
export type Sheet = {
  name: string;
  rows: number;
  columns: number;
  state: string;
  cells: Record<string, SheetCell>;
  merges: string[];
};
export type RowKind = "title" | "header" | "data" | "total" | "empty";
export type Align = "left" | "right";

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export const columnName = (n: number): string =>
  n > 26
    ? columnName(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26))
    : String.fromCharCode(64 + n);

export const cellCoords = (address: string) => {
  const m = address.match(/^([A-Z]+)(\d+)$/)!;
  return [Number(m[2]), [...m[1]].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0)] as const;
};

const ISO_DATE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/;
const isPlaceholder = (value: unknown) =>
  value === null || value === undefined || value === "" || value === "-" || value === "—";

function formatNumber(value: number, format: string) {
  // Só a primeira seção do formato vale para números positivos e o padrão;
  // textos entre aspas, cores e condições não mudam os dígitos exibidos.
  const section = (format.split(";")[0] ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  const general = !section || /general/i.test(section) || !/[0#]/.test(section);
  if (general)
    return new Intl.NumberFormat("pt-BR", { useGrouping: false, maximumFractionDigits: 10 }).format(
      value,
    );
  const percent = section.includes("%");
  const decimals = section.match(/\.([0#]+)/)?.[1] ?? "";
  return (
    new Intl.NumberFormat("pt-BR", {
      useGrouping: section.includes(","),
      minimumFractionDigits: (decimals.match(/0/g) ?? []).length,
      maximumFractionDigits: decimals.length,
    }).format(percent ? value * 100 : value) + (percent ? "%" : "")
  );
}

export function formatSheetCell(cell: SheetCell | undefined) {
  if (!cell || cell.value === null || cell.value === undefined) return "";
  const { value } = cell;
  if (typeof value === "number") return formatNumber(value, cell.format ?? "");
  const date = value.match(ISO_DATE);
  if (date) {
    const [, y, m, d, hh, mm] = date;
    return `${d}/${m}/${y}` + (hh !== "00" || mm !== "00" ? ` ${hh}:${mm}` : "");
  }
  return value;
}

// Números inteiros longos (CADRI, MTR, certificados) são códigos, não
// quantidades: ficam alinhados como texto para não parecerem valores.
const isQuantity = (cell: SheetCell) =>
  typeof cell.value === "number" && !(Number.isInteger(cell.value) && Math.abs(cell.value) >= 1e6);

const isUpperText = (value: unknown) =>
  typeof value === "string" && /\p{L}/u.test(value) && value === value.toLocaleUpperCase("pt-BR");

export function analyzeSheet(sheet: Sheet) {
  const merged = new Map<string, { rowSpan: number; colSpan: number }>(),
    covered = new Set<string>();
  for (const range of sheet.merges) {
    const [start, end] = range.split(":"),
      [r, c] = cellCoords(start),
      [lastR, lastC] = cellCoords(end ?? start);
    merged.set(start, { rowSpan: lastR - r + 1, colSpan: lastC - c + 1 });
    for (let y = r; y <= lastR; y++)
      for (let x = c; x <= lastC; x++) if (y !== r || x !== c) covered.add(`${columnName(x)}${y}`);
  }

  const rowKind: Record<number, RowKind> = {};
  let seenData = false;
  for (let r = 1; r <= sheet.rows; r++) {
    const cells: SheetCell[] = [];
    for (let c = 1; c <= sheet.columns; c++) {
      const address = `${columnName(c)}${r}`;
      const cell = sheet.cells[address];
      if (!covered.has(address) && cell && cell.value !== null && cell.value !== "")
        cells.push(cell);
    }
    const values = cells.map((cell) => cell.value);
    const hasMeasure = cells.some(
      (cell) =>
        typeof cell.value === "number" ||
        cell.type === "d" ||
        (typeof cell.value === "string" && ISO_DATE.test(cell.value)),
    );
    const textual = values.filter((v) => typeof v === "string" && !isPlaceholder(v));
    let kind: RowKind;
    if (!cells.length) kind = "empty";
    else if (
      hasMeasure &&
      values.some((v) => typeof v === "string" && /^\s*(sub)?total\b/i.test(v))
    )
      kind = "total";
    else if (hasMeasure) kind = "data";
    else if (textual.length >= 3 && textual.every(isUpperText)) kind = "header";
    else if (!seenData) kind = cells.length >= 3 ? "header" : "title";
    else kind = "data";
    if (kind === "data" || kind === "total") seenData = true;
    rowKind[r] = kind;
  }

  const columnAlign: Record<number, Align> = {};
  for (let c = 1; c <= sheet.columns; c++) {
    let quantities = 0,
      others = 0;
    for (let r = 1; r <= sheet.rows; r++) {
      if (rowKind[r] !== "data" && rowKind[r] !== "total") continue;
      const address = `${columnName(c)}${r}`;
      const cell = sheet.cells[address];
      if (!cell || covered.has(address) || (merged.get(address)?.colSpan ?? 1) > 1) continue;
      if (isPlaceholder(cell.value)) continue;
      if (isQuantity(cell)) quantities++;
      else others++;
    }
    columnAlign[c] = quantities > others ? "right" : "left";
  }

  return { merged, covered, rowKind, columnAlign };
}

export type SheetGroup = { key: "summary" | "months" | "other"; label: string; sheets: Sheet[] };

export function groupSheets(sheets: Sheet[]): SheetGroup[] {
  const isEmpty = (s: Sheet) => !Object.keys(s.cells).length;
  const monthIndex = (s: Sheet) => MONTH_NAMES.indexOf(s.name.trim().toLocaleLowerCase("pt-BR"));
  const summary = sheets.filter(
    (s) => !isEmpty(s) && s.state === "visible" && /^resumo/i.test(s.name.trim()),
  );
  const months = sheets
    .filter((s) => s.state === "visible" && monthIndex(s) >= 0)
    .sort((a, b) => monthIndex(a) - monthIndex(b));
  const other = sheets.filter((s) => !summary.includes(s) && !months.includes(s));
  return (
    [
      { key: "summary", label: "Resumos", sheets: summary },
      { key: "months", label: "Meses", sheets: months },
      { key: "other", label: "Outras abas", sheets: other },
    ] as SheetGroup[]
  ).filter((group) => group.sheets.length);
}
