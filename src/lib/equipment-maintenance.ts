export type MaintenanceAsset = {
  id: string;
  type: "equipment" | "dumpster";
  name: string;
  kind: string;
  active: boolean;
};
export type MaintenanceStatus =
  "ok" | "due_soon" | "overdue" | "unconfigured" | "needs_reading" | "paused";
export type MaintenancePlan = {
  id: string;
  equipment_id: string | null;
  dumpster_id: string | null;
  name: string;
  instructions: string;
  interval_days: number | null;
  interval_km: number | null;
  interval_hours: number | null;
  last_done_on: string | null;
  last_done_km: number | null;
  last_done_hours: number | null;
  notify_days: number;
  notify_km: number;
  notify_hours: number;
  active: boolean;
  updated_at: string;
  status: MaintenanceStatus;
  due_on: string | null;
  due_km: number | null;
  due_hours: number | null;
  remaining_days: number | null;
  remaining_km: number | null;
  remaining_hours: number | null;
  needs_setup: boolean;
  needs_reading: boolean;
  has_history: boolean;
  asset_active: boolean;
};
export type EquipmentUsage = {
  equipment_id: string;
  odometer_km: number | null;
  operating_hours: number | null;
  km_updated_at: string | null;
  hours_updated_at: string | null;
};
export type MaintenanceRecord = {
  id: string;
  plan_id: string;
  service_name: string;
  performed_on: string;
  odometer_km: number | null;
  operating_hours: number | null;
  provider: string;
  cost: number | null;
  notes: string;
  created_at: string;
};
export type MaintenanceFile = {
  id: string;
  record_id: string;
  file_name: string;
  storage_path: string;
};

export const MAINTENANCE_STATUS: Record<
  MaintenanceStatus,
  { label: string; tone: string; rank: number }
> = {
  overdue: {
    label: "Pendente / vencida",
    tone: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200",
    rank: 0,
  },
  due_soon: {
    label: "Próxima",
    tone: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
    rank: 1,
  },
  needs_reading: {
    label: "Atualizar leitura",
    tone: "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
    rank: 2,
  },
  unconfigured: { label: "A configurar", tone: "bg-muted text-muted-foreground", rank: 3 },
  ok: {
    label: "Em dia",
    tone: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
    rank: 4,
  },
  paused: { label: "Pausada", tone: "bg-muted text-muted-foreground", rank: 5 },
};
export const todayInBrazil = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const maintenanceNumber = (n: number) =>
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);
export const maintenanceDate = (date: string | null) =>
  date ? date.slice(0, 10).split("-").reverse().join("/") : "Não informada";
export const plansForAsset = (
  plans: MaintenancePlan[],
  asset: Pick<MaintenanceAsset, "id" | "type">,
) =>
  plans.filter((p) => (asset.type === "equipment" ? p.equipment_id : p.dumpster_id) === asset.id);
export const sortMaintenancePlans = (plans: MaintenancePlan[]) =>
  [...plans].sort(
    (a, b) =>
      MAINTENANCE_STATUS[a.status].rank - MAINTENANCE_STATUS[b.status].rank ||
      a.name.localeCompare(b.name, "pt-BR"),
  );
export function maintenanceSummary(plans: MaintenancePlan[]): { label: string; tone: string } {
  const active = plans.filter((p) => p.active && p.asset_active);
  if (!active.length) return { label: "Configurar preventivo", tone: "text-muted-foreground" };
  const first = sortMaintenancePlans(active)[0];
  const count = active.filter((p) => p.status === first.status).length;
  return {
    label:
      first.status === "overdue"
        ? `${count} ${count > 1 ? "manutenções pendentes" : "manutenção pendente"}`
        : first.status === "due_soon"
          ? `${count} próxima${count > 1 ? "s" : ""}`
          : MAINTENANCE_STATUS[first.status].label,
    tone: MAINTENANCE_STATUS[first.status].tone,
  };
}
export function maintenanceDueText(plan: MaintenancePlan): string[] {
  const parts: string[] = [];
  if (plan.due_on) parts.push(`Até ${maintenanceDate(plan.due_on)}`);
  if (plan.due_km !== null)
    parts.push(
      `${maintenanceNumber(plan.due_km)} km${plan.remaining_km !== null ? ` (${plan.remaining_km > 0 ? "faltam " : "atingido há "}${maintenanceNumber(Math.abs(plan.remaining_km))} km)` : ""}`,
    );
  if (plan.due_hours !== null)
    parts.push(
      `${maintenanceNumber(plan.due_hours)} h${plan.remaining_hours !== null ? ` (${plan.remaining_hours > 0 ? "faltam " : "atingido há "}${maintenanceNumber(Math.abs(plan.remaining_hours))} h)` : ""}`,
    );
  return parts;
}
export type MaintenanceSuggestion = { name: string; instructions: string };
const oil = {
  name: "Troca de óleo e filtro do motor",
  instructions:
    "Informe a especificação do óleo aprovada pelo fabricante, viscosidade, quantidade e filtro. Defina o intervalo conforme o manual e as condições de uso deste veículo.",
};
const hydraulic = {
  name: "Sistema hidráulico e implementos",
  instructions:
    "Inspecionar mangueiras, conexões e vazamentos; verificar óleo, filtros, bombas e pontos de lubrificação conforme o manual do implemento. Usar horas de funcionamento quando aplicável.",
};
export function maintenanceSuggestions(asset: MaintenanceAsset): MaintenanceSuggestion[] {
  if (asset.type === "dumpster")
    return [
      {
        name: "Estrutura, soldas e corrosão",
        instructions:
          "Inspecionar piso, laterais, soldas e corrosão. Registrar danos e encaminhar para avaliação antes do uso quando necessário.",
      },
      {
        name: "Portas, travas e pontos de içamento",
        instructions:
          "Conferir portas, dobradiças, travas, ganchos e pontos de içamento conforme as orientações do fabricante.",
      },
    ];
  if (asset.kind === "Veículo")
    return [
      oil,
      {
        name: "Filtros de ar e combustível",
        instructions:
          "Inspecionar filtros e separador de água, quando aplicável; substituir conforme o manual.",
      },
      {
        name: "Freios",
        instructions:
          "Revisar desgaste e funcionamento do sistema de freios, incluindo o sistema pneumático quando aplicável.",
      },
      {
        name: "Pneus e alinhamento",
        instructions:
          "Verificar pressão, desgaste, danos e alinhamento; registrar trocas e rodízio conforme indicação do fabricante.",
      },
      {
        name: "Arrefecimento e correias",
        instructions:
          "Verificar líquido de arrefecimento, radiador, mangueiras, correias e vazamentos conforme o manual.",
      },
      {
        name: "Câmbio, diferencial, suspensão e direção",
        instructions: "Revisar lubrificantes, folgas e componentes conforme o manual do veículo.",
      },
      {
        name: "Bateria, iluminação e elétrica",
        instructions: "Verificar bateria, conexões, luzes e sinalização.",
      },
      hydraulic,
    ];
  return [
    {
      name: "Inspeção e lubrificação",
      instructions:
        "Inspecionar componentes, fixações e proteções e lubrificar os pontos indicados no manual deste equipamento.",
    },
    hydraulic,
    {
      name: "Revisão elétrica e segurança",
      instructions:
        "Verificar cabos, conexões, comandos e dispositivos de proteção aplicáveis ao equipamento.",
    },
  ];
}
export function optionalMaintenanceNumber(
  value: string,
  label: string,
  integer = false,
): number | null {
  if (!value.trim()) return null;
  const n = Number(value.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n)))
    throw Error(`Informe um valor válido em ${label}.`);
  return n;
}
export const MAINTENANCE_BUCKET = "equipment-maintenance";
export function maintenanceFileExtension(file: Pick<File, "name" | "size" | "type">): string {
  if (file.size === 0 || file.size > 15 * 1024 * 1024)
    throw Error("Cada anexo precisa ter conteúdo e no máximo 15 MB.");
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime: Record<string, string[]> = {
    pdf: ["application/pdf"],
    jpg: ["image/jpeg"],
    jpeg: ["image/jpeg"],
    png: ["image/png"],
    webp: ["image/webp"],
    heic: ["image/heic", "image/heif", ""],
    heif: ["image/heif", "image/heic", ""],
  };
  if (!mime[ext]?.includes(file.type))
    throw Error("Anexe PDF ou fotos JPG, PNG, WebP, HEIC ou HEIF.");
  if (file.name.length > 255) throw Error("Use um nome de arquivo com até 255 caracteres.");
  return ext;
}
