// Cálculos do painel da assessoria (tela inicial). Tudo aqui é só leitura:
// unidades, destinos e datas são normalizados para exibir, nunca gravados.
import type { AdvisoryEntry, AdvisoryReport, CatalogItem, CellValue } from "./advisory";

export type AlertKind = "cadri-vencido" | "cadri-vencendo" | "limite";
export const ALERT_KINDS: AlertKind[] = ["cadri-vencido", "cadri-vencendo", "limite"];
export const EXPIRING_DAYS = 60;
export const LIMIT_WARNING = 80;

export type DashboardInput = {
  report: AdvisoryReport;
  clientName: string;
  entries: AdvisoryEntry[];
};
export type DashboardAlert = {
  kind: AlertKind;
  reportId: string;
  clientName: string;
  label: string;
  detail: string;
  catalogKeys: string[];
  cadri?: string;
  days?: number;
  percent?: number;
};
export type EntryFilter = {
  mes?: number;
  residuo?: string;
  destino?: string;
  cadri?: string;
  alerta?: AlertKind;
};

const round = (n: number, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits;
const fold = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
const isBlank = (value: CellValue | undefined) =>
  value === null ||
  value === undefined ||
  String(value).trim() === "" ||
  value === "-" ||
  value === "—";

const unitFactor = (unit: CellValue) => {
  const u = fold(unit).replace(/\.$/, "");
  if (["kg", "kgs", "quilo", "quilos"].includes(u)) return 0.001;
  if (["t", "ton", "tons", "tonelada", "toneladas"].includes(u)) return 1;
  return null;
};

export function toTons(weight: CellValue, unit: CellValue): number | null {
  const factor = unitFactor(unit);
  if (typeof weight !== "number" || factor === null) return null;
  return round(weight * factor);
}

export function parseCadriDate(value: CellValue): string | null {
  if (typeof value !== "string") return null;
  const iso = value.match(/^(\d{4})-(\d\d)-(\d\d)/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  return null;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const brDate = (iso: string) => iso.split("-").reverse().join("/");

export function destinationKey(name: CellValue): string {
  const words = fold(name)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  return words[0].length >= 3 ? words[0] : words.slice(0, 2).join(" ");
}

const cadriKey = (value: CellValue) => (isBlank(value) ? "" : String(value).replace(/\D/g, ""));
const active = (entries: AdvisoryEntry[]) => entries.filter((e) => !e.deleted_at);

// Itens que dividem um CADRI valem pelo vencimento válido mais próximo do grupo.
function cadriState(items: CatalogItem[], today: string) {
  const expiry = items
    .map((i) => parseCadriDate(i.cadri_expiry))
    .filter((d): d is string => !!d)
    .sort()[0];
  if (!expiry) return null;
  const days = daysBetween(today, expiry);
  return {
    expiry,
    days,
    kind: days < 0 ? "cadri-vencido" : days <= EXPIRING_DAYS ? "cadri-vencendo" : null,
  };
}

function limitUsage(item: CatalogItem, entries: AdvisoryEntry[]) {
  const toLimitUnit = unitFactor(item.unit);
  if (typeof item.annual_limit !== "number" || item.annual_limit <= 0 || toLimitUnit === null)
    return null;
  const tons = entries
    .filter((e) => e.catalog_key === item.id)
    .reduce((sum, e) => sum + (toTons(e.fields.weight, e.fields.unit) ?? 0), 0);
  const used = round(tons / toLimitUnit);
  return { used, limit: item.annual_limit, percent: round((used / item.annual_limit) * 100, 1) };
}

export function buildDashboard(inputs: DashboardInput[], today: string) {
  const alerts: DashboardAlert[] = [];
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, tons: 0, count: 0 }));
  const limits: {
    reportId: string;
    clientName: string;
    catalogKey: string;
    residue: string;
    cadri: string;
    used: number;
    limit: number;
    unit: string;
    percent: number;
  }[] = [];
  const destinations = new Map<
    string,
    { key: string; label: string; count: number; tons: number }
  >();
  let totalTons = 0,
    entryCount = 0,
    excludedCount = 0;

  for (const { report, clientName, entries } of inputs) {
    const live = active(entries);
    // Um alerta por número de CADRI: vários resíduos costumam dividir o mesmo.
    const byCadri = new Map<string, CatalogItem[]>();
    for (const item of report.catalog) {
      const key = cadriKey(item.cadri);
      if (key) byCadri.set(key, [...(byCadri.get(key) ?? []), item]);
    }
    for (const [cadri, items] of byCadri) {
      const state = cadriState(items, today);
      if (!state?.kind) continue;
      const residues = [
        ...new Set(items.map((i) => String(i.residue ?? "").trim()).filter(Boolean)),
      ];
      alerts.push({
        kind: state.kind as AlertKind,
        reportId: report.id,
        clientName,
        cadri,
        days: state.days,
        catalogKeys: items.map((i) => i.id),
        label: `CADRI ${items[0].cadri}`,
        detail:
          (state.days < 0
            ? `Venceu em ${brDate(state.expiry)}`
            : state.days === 0
              ? "Vence hoje"
              : `Vence em ${state.days} ${state.days === 1 ? "dia" : "dias"} (${brDate(state.expiry)})`) +
          (residues.length ? ` · ${residues.join(", ")}` : ""),
      });
    }
    for (const item of report.catalog) {
      const usage = limitUsage(item, live);
      if (!usage) continue;
      const residue = String(item.residue ?? "Resíduo").trim();
      limits.push({
        reportId: report.id,
        clientName,
        catalogKey: item.id,
        residue,
        cadri: isBlank(item.cadri) ? "" : String(item.cadri),
        unit: String(item.unit).trim(),
        ...usage,
      });
      if (usage.percent >= LIMIT_WARNING)
        alerts.push({
          kind: "limite",
          reportId: report.id,
          clientName,
          catalogKeys: [item.id],
          percent: Math.round(usage.percent),
          label: residue,
          detail: `${Math.round(usage.percent)}% do limite anual do CADRI`,
        });
    }
    for (const e of live) {
      entryCount++;
      const tons = toTons(e.fields.weight, e.fields.unit);
      const month = months[e.month - 1];
      if (month) month.count++;
      if (tons === null) excludedCount++;
      else {
        totalTons += tons;
        if (month) month.tons = round(month.tons + tons);
      }
      const key = destinationKey(e.fields.destination);
      if (!key) continue;
      const label = String(e.fields.destination).trim();
      const group = destinations.get(key) ?? { key, label, count: 0, tons: 0 };
      group.count++;
      group.tons = round(group.tons + (tons ?? 0));
      if (label.length > group.label.length) group.label = label;
      destinations.set(key, group);
    }
  }

  const order: Record<AlertKind, number> = { "cadri-vencido": 0, "cadri-vencendo": 1, limite: 2 };
  alerts.sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      (a.days ?? 0) - (b.days ?? 0) ||
      (b.percent ?? 0) - (a.percent ?? 0),
  );
  return {
    alerts,
    totalTons: round(totalTons),
    entryCount,
    excludedCount,
    monthsWithEntries: months.filter((m) => m.count).length,
    months,
    limits: limits.sort((a, b) => b.percent - a.percent),
    destinations: [...destinations.values()].sort((a, b) => b.count - a.count || b.tons - a.tons),
  };
}
export type Dashboard = ReturnType<typeof buildDashboard>;

export function matchesEntryFilter(
  entry: AdvisoryEntry,
  report: AdvisoryReport,
  filter: EntryFilter,
  today: string,
): boolean {
  if (entry.deleted_at) return false;
  if (filter.mes && entry.month !== filter.mes) return false;
  if (
    filter.residuo &&
    entry.catalog_key !== filter.residuo &&
    fold(entry.fields.residue) !== fold(filter.residuo)
  )
    return false;
  if (filter.destino && destinationKey(entry.fields.destination) !== destinationKey(filter.destino))
    return false;
  const item = report.catalog.find((c) => c.id === entry.catalog_key);
  if (filter.cadri && cadriKey(item?.cadri ?? entry.fields.cadri) !== cadriKey(filter.cadri))
    return false;
  if (filter.alerta === "limite") return !!item && limitUsage(item, []) !== null;
  if (filter.alerta) {
    const key = cadriKey(item?.cadri ?? null);
    const group = key
      ? report.catalog.filter((c) => cadriKey(c.cadri) === key)
      : item
        ? [item]
        : [];
    return cadriState(group, today)?.kind === filter.alerta;
  }
  return true;
}

export function parseEntryFilter(search: Record<string, unknown>): EntryFilter {
  const filter: EntryFilter = {};
  const mes = Number(search.mes);
  if (Number.isInteger(mes) && mes >= 1 && mes <= 12) filter.mes = mes;
  for (const key of ["residuo", "destino", "cadri"] as const) {
    const value = search[key];
    if (typeof value === "string" && value.trim() && value.length <= 200) filter[key] = value;
  }
  if (ALERT_KINDS.includes(search.alerta as AlertKind)) filter.alerta = search.alerta as AlertKind;
  return filter;
}

// Filtros da URL só valem se existirem neste relatório; o resto é descartado
// (sem chip "Filtrando por" para um valor inventado).
export function validEntryFilter(
  filter: EntryFilter,
  report: AdvisoryReport,
  entries: AdvisoryEntry[],
): EntryFilter {
  const next: EntryFilter = { ...filter };
  if (
    next.residuo &&
    !report.catalog.some((c) => c.id === next.residuo) &&
    !entries.some((e) => fold(e.fields.residue) === fold(next.residuo))
  )
    delete next.residuo;
  if (
    next.destino &&
    !entries.some((e) => destinationKey(e.fields.destination) === destinationKey(next.destino!))
  )
    delete next.destino;
  if (next.cadri) {
    const key = cadriKey(next.cadri);
    if (
      !key ||
      (!report.catalog.some((c) => cadriKey(c.cadri) === key) &&
        !entries.some((e) => cadriKey(e.fields.cadri) === key))
    )
      delete next.cadri;
  }
  return next;
}

// Resíduos que podem ser escolhidos numa retirada: some quem tem CADRI vencido
// (a retirada não pode usar CADRI vencido). Sem validade legível, continua na lista.
// `keepId` mantém o resíduo de um lançamento já existente, para editar sem perder o vínculo.
export function selectableCatalog<T extends Pick<CatalogItem, "id" | "cadri_expiry">>(
  catalog: T[],
  today: string,
  keepId?: string | null,
): T[] {
  return catalog.filter((c) => {
    if (keepId && c.id === keepId) return true;
    const expiry = parseCadriDate(c.cadri_expiry);
    return !expiry || expiry >= today;
  });
}
