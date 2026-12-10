import type { AdvisoryEntry, AdvisoryReport, CellValue } from "./advisory";

export const TREATMENTS = [
  "Rerrefino",
  "Reutilização",
  "Coprocessamento/incineração",
  "Aterro classe I",
  "Aterro classe II",
  "Tratamento",
  "Reciclagem",
  "Reprocessamento",
  "Descontaminação",
] as const;
export type Classification = {
  key: string;
  description: string;
  waste_code: string;
  waste_class: string;
  physical_state: string;
  destination_code: string;
  packaging: string;
  treatment: string;
};
export type ReportSettings = {
  company: string;
  address: string;
  city: string;
  cetesb: string;
  classifications: Classification[];
};
export type ReportPeriod = { from: number; to: number };
export type DerivedRow = {
  key: string;
  categoryKey: string;
  residue: string;
  description: string;
  destination: string;
  cadri: string;
  expiry: string;
  annualLimit: string;
  classification: Classification;
  tonnes: number | null;
  originalAmount: number | null;
  originalUnit: string;
  entries: AdvisoryEntry[];
};
export type DerivedReport = {
  rows: DerivedRow[];
  sustainability: { treatment: string; rows: DerivedRow[]; tonnes: number; incomplete: boolean }[];
  entries: AdvisoryEntry[];
  issues: string[];
  missingMonths: number[];
  tonnes: number;
  incomplete: boolean;
};
export const normalText = (value: CellValue | undefined) =>
  String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
const text = (v: CellValue | undefined) => (v == null ? "" : String(v).trim());
export const reportNumber = (n: number) =>
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 6 }).format(n);
const round = (n: number) => Math.round((n + Number.EPSILON) * 1e9) / 1e9;
export function unitFactor(unit: CellValue | undefined): number | null {
  const value = normalText(unit).replace(/\.$/, "");
  if (["t", "ton", "tonelada", "toneladas"].includes(value)) return 1;
  if (["kg", "quilograma", "quilogramas"].includes(value)) return 0.001;
  if (["g", "grama", "gramas"].includes(value)) return 0.000001;
  return null;
}
export function categoryKey(entry: AdvisoryEntry) {
  return (
    entry.catalog_key ||
    `avulso:${normalText(entry.fields.residue)}:${normalText(entry.fields.destination)}`
  );
}
export const blankClassification = (key: string, description = ""): Classification => ({
  key,
  description,
  waste_code: "",
  waste_class: "",
  physical_state: "",
  destination_code: "",
  packaging: "",
  treatment: "",
});
export function settingsFor(
  report: AdvisoryReport,
  clientName: string,
  entries: AdvisoryEntry[],
): ReportSettings {
  const saved = report.report_settings;
  const classifications = new Map<string, Classification>();
  for (const c of report.catalog)
    classifications.set(c.id, blankClassification(c.id, text(c.residue)));
  for (const e of entries)
    if (!e.deleted_at && !classifications.has(categoryKey(e)))
      classifications.set(
        categoryKey(e),
        blankClassification(categoryKey(e), text(e.fields.residue)),
      );
  for (const c of saved?.classifications ?? [])
    if (classifications.has(c.key))
      classifications.set(c.key, { ...classifications.get(c.key)!, ...c });
  return {
    company: saved?.company ?? clientName,
    address: saved?.address ?? "",
    city: saved?.city ?? "",
    cetesb: saved?.cetesb ?? "",
    classifications: [...classifications.values()],
  };
}
const canonicalDestination = (value: CellValue | undefined) => {
  const name = normalText(value);
  return (
    (
      {
        "nova amb": "nova ambiental",
        "sistema nova ambiental": "nova ambiental",
        metallum: "metalum",
      } as Record<string, string>
    )[name] ?? name
  );
};
function limitLabel(value: CellValue | undefined, unit: CellValue | undefined) {
  if (typeof value !== "number") return text(value);
  const factor = unitFactor(unit);
  return factor == null
    ? `${reportNumber(value)} ${text(unit) || "(sem unidade)"}/ano`
    : `${reportNumber(round(value * factor))} t/ano`;
}
export function deriveReports(
  report: AdvisoryReport,
  entries: AdvisoryEntry[],
  settings: ReportSettings,
  period: ReportPeriod,
): DerivedReport {
  if (
    !Number.isInteger(period.from) ||
    !Number.isInteger(period.to) ||
    period.from < 1 ||
    period.to > 12 ||
    period.from > period.to
  )
    throw Error("Selecione um período válido.");
  const catalog = new Map(report.catalog.map((c) => [c.id, c]));
  const metadata = new Map(settings.classifications.map((c) => [c.key, c]));
  // Nunca calcula retiradas a partir do acumulado anual, do resumo ou do limite.
  const selected = entries.filter(
    (e) =>
      e.report_id === report.id && !e.deleted_at && e.month >= period.from && e.month <= period.to,
  );
  const groups = new Map<string, DerivedRow>();
  const issues = new Set<string>();
  for (const e of selected) {
    const f = e.fields,
      c = catalog.get(e.catalog_key ?? ""),
      category = categoryKey(e);
    const classification = metadata.get(category) ?? blankClassification(category, text(f.residue));
    const factor = unitFactor(f.unit);
    const validWeight = typeof f.weight === "number" && Number.isFinite(f.weight) && f.weight >= 0;
    const destination =
      c && canonicalDestination(c.destination) === canonicalDestination(f.destination)
        ? text(c.destination)
        : text(f.destination);
    // CADRIs, validade, limite e destinos diferentes permanecem separados no inventário.
    const limit = limitLabel(f.annual_limit, f.unit);
    const key = JSON.stringify([
      category,
      text(f.cadri),
      text(f.cadri_expiry),
      canonicalDestination(destination),
      limit,
      factor === null ? normalText(f.unit) || "sem unidade" : "t",
    ]);
    let row = groups.get(key);
    if (!row) {
      row = {
        key,
        categoryKey: category,
        residue: text(c?.residue ?? f.residue),
        description: classification.description || text(c?.residue ?? f.residue),
        destination,
        cadri: text(f.cadri),
        expiry: text(f.cadri_expiry),
        annualLimit: limit,
        classification,
        tonnes: factor === null ? null : 0,
        originalAmount: 0,
        originalUnit: factor === null ? text(f.unit) || "sem unidade" : "t",
        entries: [],
      };
      groups.set(key, row);
    }
    row.entries.push(e);
    if (!validWeight) {
      row.tonnes = null;
      row.originalAmount = null;
      issues.add(`${row.residue}: peso não informado ou inválido em ${text(f.date)}.`);
    } else {
      if (row.originalAmount !== null)
        row.originalAmount = round(row.originalAmount + (f.weight as number) * (factor ?? 1));
      if (row.tonnes !== null && factor !== null)
        row.tonnes = round(row.tonnes + (f.weight as number) * factor);
    }
    if (factor === null)
      issues.add(
        `${row.residue}: ${text(f.date)} tem unidade ${text(f.unit) ? `“${text(f.unit)}” sem conversão para toneladas` : "não informada"}. Quantidade preservada e separada do total em toneladas.`,
      );
    if (c && unitFactor(c.unit) !== null && factor !== null && factor !== unitFactor(c.unit))
      issues.add(
        `${row.residue}: unidade do lançamento (${text(f.unit)}) difere do cadastro (${text(c.unit)}) em ${text(f.date)}. Foi mantida a unidade do lançamento.`,
      );
  }
  const rows = [...groups.values()].sort(
    (a, b) =>
      report.catalog.findIndex((c) => c.id === a.categoryKey) -
        report.catalog.findIndex((c) => c.id === b.categoryKey) || a.cadri.localeCompare(b.cadri),
  );
  for (const row of rows) {
    const missing = [
      ["código de resíduo", row.classification.waste_code],
      ["classe", row.classification.waste_class],
      ["estado físico", row.classification.physical_state],
      ["código de destino", row.classification.destination_code],
      ["acondicionamento", row.classification.packaging],
      ["destinação para sustentabilidade", row.classification.treatment],
    ]
      .filter(([, value]) => !value)
      .map(([label]) => label);
    if (missing.length) issues.add(`${row.residue}: preencher ${missing.join(", ")}.`);
  }
  const sustainability = [...TREATMENTS, "Não classificado"]
    .map((treatment) => {
      const merged = new Map<string, DerivedRow>();
      for (const r of rows.filter(
        (r) => (r.classification.treatment || "Não classificado") === treatment,
      )) {
        const key = JSON.stringify([
          normalText(r.description),
          r.classification.waste_class,
          canonicalDestination(r.destination),
          r.originalUnit,
        ]);
        const prior = merged.get(key);
        if (!prior) merged.set(key, { ...r, entries: [...r.entries] });
        else {
          prior.entries.push(...r.entries);
          prior.tonnes =
            prior.tonnes === null || r.tonnes === null ? null : round(prior.tonnes + r.tonnes);
          prior.originalAmount =
            prior.originalAmount === null || r.originalAmount === null
              ? null
              : round(prior.originalAmount + r.originalAmount);
        }
      }
      const list = [...merged.values()];
      return {
        treatment,
        rows: list,
        tonnes: round(list.reduce((sum, r) => sum + (r.tonnes ?? 0), 0)),
        incomplete: list.some((r) => r.tonnes === null),
      };
    })
    .filter((g) => g.rows.length);
  const missingMonths = Array.from(
    { length: period.to - period.from + 1 },
    (_, i) => i + period.from,
  ).filter((m) => !selected.some((e) => e.month === m));
  return {
    rows,
    sustainability,
    entries: selected,
    issues: [...issues],
    missingMonths,
    tonnes: round(rows.reduce((sum, r) => sum + (r.tonnes ?? 0), 0)),
    incomplete: rows.some((r) => r.tonnes === null),
  };
}
export function quantityLabel(row: DerivedRow) {
  return row.tonnes !== null
    ? `${reportNumber(row.tonnes)} t`
    : row.originalAmount !== null
      ? `${reportNumber(row.originalAmount)} (${row.originalUnit})`
      : "Peso não informado";
}
