export const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
export const FIELD_LABELS = {
  date: "Data / período",
  cadri: "Nº CADRI",
  cadri_expiry: "Vencimento do CADRI",
  generator: "Gerador",
  mtr: "MTR",
  certificate: "Certificado",
  residue: "Resíduo",
  destination: "Destino",
  weight: "Peso",
  unit: "Unidade",
  annual_total: "Total retirado anual",
  annual_limit: "Limite anual",
  balance: "Saldo",
} as const;
export type FieldKey = keyof typeof FIELD_LABELS;
export const FIELD_KEYS = Object.keys(FIELD_LABELS) as FieldKey[];
export type CellValue = string | number | null;
export type EntryFields = Record<FieldKey, CellValue>;
export type AdvisoryEntry = {
  id: string;
  report_id: string;
  month: number;
  position: number;
  fields: EntryFields;
  catalog_key: string | null;
  revision: number;
  source_sheet: string | null;
  source_row: number | null;
  imported_fields: EntryFields | null;
  deleted_at: string | null;
  updated_at: string;
};
export type ReportListItem = {
  id: string;
  client_id: string;
  client_name: string;
  year: number;
  source_name: string | null;
  entry_count: number;
  months_count: number;
};
export type CatalogItem = {
  id: string;
  cadri: CellValue;
  cadri_expiry: CellValue;
  ibama: CellValue;
  residue: CellValue;
  destination: CellValue;
  unit: CellValue;
  annual_total: CellValue;
  annual_limit: CellValue;
  balance: CellValue;
};
export type SourceSheet = {
  name: string;
  rows: number;
  columns: number;
  state: string;
  cells: Record<string, { value: CellValue; type: string; format: string }>;
  merges: string[];
};
export type SourceSnapshot = {
  sheets: SourceSheet[];
  issues: { sheet: string; cell: string; message: string }[];
  nonempty_cells: number;
  sha256: string;
  entries: unknown[];
};
export type AdvisoryReport = {
  id: string;
  client_id: string;
  year: number;
  catalog: CatalogItem[];
  original_path: string | null;
  source_name: string | null;
  source_snapshot: SourceSnapshot | null;
  report_settings?: import("./advisory-derived-reports").ReportSettings;
  settings_revision?: number;
};
export const displayCell = (value: CellValue | undefined) => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number")
    return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 10 }).format(value);
  return /^\d{4}-\d\d-\d\dT00:00:00$/.test(value)
    ? value.slice(0, 10).split("-").reverse().join("/")
    : value;
};
// MTR é um código: mesmo salvo como número, aparece sem ponto de milhar.
export const displayCode = (value: CellValue | undefined) =>
  typeof value === "number" ? String(value) : displayCell(value);
export const inputCell = (value: CellValue | undefined) =>
  typeof value === "number" ? String(value).replace(".", ",") : (value ?? "");
export function parseAmount(text: string): CellValue {
  const value = text.trim();
  if (!value) return null;
  if (value === "-") return "-";
  const normal = value.includes(",") ? value.replace(/\./g, "").replace(",", ".") : value;
  if (!/^-?\d+(\.\d+)?$/.test(normal) || !Number.isFinite(Number(normal)))
    throw Error("Use um número válido, como 12,50.");
  return Number(normal);
}
export function formFields(values: Record<FieldKey, string>): EntryFields {
  return Object.fromEntries(
    FIELD_KEYS.map((k) => [
      k,
      ["weight", "annual_total", "annual_limit", "balance"].includes(k)
        ? parseAmount(values[k])
        : values[k] || null,
    ]),
  ) as EntryFields;
}
export function emptyFields(generator: string): Record<FieldKey, string> {
  return { ...Object.fromEntries(FIELD_KEYS.map((k) => [k, ""])), generator } as Record<
    FieldKey,
    string
  >;
}
export const normalizedUnit = (value: CellValue) =>
  String(value ?? "")
    .trim()
    .toLowerCase() || "Sem unidade";
const rounded = (n: number) => Math.round((n + Number.EPSILON) * 1e8) / 1e8;
export function summarizeEntries(entries: AdvisoryEntry[], catalog: CatalogItem[]) {
  const groups = new Map<
    string,
    {
      key: string;
      residue: string;
      destination: string;
      cadri: string;
      unit: string;
      months: (number | null)[];
      total: number;
      count: number;
    }
  >();
  for (const e of entries) {
    if (e.deleted_at) continue;
    const f = e.fields,
      item = catalog.find((c) => c.id === e.catalog_key),
      unit = normalizedUnit(f.unit);
    const key = JSON.stringify([e.catalog_key || [f.residue, f.cadri, f.destination], unit]);
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        residue: String(item?.residue ?? f.residue ?? ""),
        destination: String(item?.destination ?? f.destination ?? ""),
        cadri: String(f.cadri ?? "—"),
        unit,
        months: Array(12).fill(null),
        total: 0,
        count: 0,
      };
      groups.set(key, g);
    }
    g.count++;
    if (typeof f.weight === "number") {
      g.months[e.month - 1] = rounded((g.months[e.month - 1] ?? 0) + f.weight);
      g.total = rounded(g.total + f.weight);
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.residue.localeCompare(b.residue, "pt-BR") ||
      a.cadri.localeCompare(b.cadri) ||
      a.unit.localeCompare(b.unit),
  );
}
// Continua o acumulado informado na planilha, sem reescrever lançamentos anteriores.
export function previousTotal(
  entries: AdvisoryEntry[],
  category: string | null,
  fields: EntryFields,
  month: number,
  editing?: AdvisoryEntry,
) {
  const same = (e: AdvisoryEntry) =>
    category
      ? e.catalog_key === category
      : e.fields.residue === fields.residue &&
        e.fields.cadri === fields.cadri &&
        e.fields.destination === fields.destination;
  const prior = entries
    .filter(
      (e) =>
        !e.deleted_at &&
        e.id !== editing?.id &&
        same(e) &&
        normalizedUnit(e.fields.unit) === normalizedUnit(fields.unit) &&
        (e.month < month || (e.month === month && (!editing || e.position < editing.position))),
    )
    .sort((a, b) => b.month - a.month || b.position - a.position);
  const last = prior[0];
  if (last && typeof last.fields.annual_total !== "number") return null;
  return last ? (last.fields.annual_total as number) : 0;
}
