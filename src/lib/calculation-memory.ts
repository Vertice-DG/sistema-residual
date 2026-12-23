/**
 * Memória de cálculo: valor por kg × peso + frete, em centavos exatos.
 * O banco recalcula os mesmos totais em colunas geradas; esta função serve
 * para mostrar a conta enquanto o formulário é preenchido.
 */
export type WeightUnit = "kg" | "t";
export const WEIGHT_UNITS: readonly { value: WeightUnit; label: string }[] = [
  { value: "kg", label: "kg" },
  { value: "t", label: "toneladas" },
];
export const CAPACITY_UNITS = ["m³", "litros", "toneladas"] as const;
export type CapacityUnit = (typeof CAPACITY_UNITS)[number];

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function calculateMemory(input: {
  weight: number | null;
  weightUnit: WeightUnit;
  pricePerKg: number | null;
  freight: number | null;
}) {
  const weight = input.weight ?? 0;
  // Peso em kg com até 3 casas, para que 0,333 t vire exatamente 333 kg.
  const weightKg = Math.round((input.weightUnit === "t" ? weight * 1000 : weight) * 1000) / 1000;
  const residueTotal = cents(weightKg * (input.pricePerKg ?? 0));
  const total = cents(residueTotal + (input.freight ?? 0));
  return { weightKg, residueTotal, total };
}

/** Lê números digitados como "1.234,56", "0,85", "12.5" ou "R$ 350". Negativos e texto viram null. */
export function parseDecimal(raw: string): number | null {
  let text = raw.replace(/[R$\s]/g, "");
  if (!text || !/^[\d.,]+$/.test(text)) return null;
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "");
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const MONTHS = [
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
/** "2026-12" → "dezembro de 2026". */
export const monthLabel = (month: string) =>
  `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;

export type StatementValues = {
  price_per_kg: number;
  freight: number;
  residue_total: number;
  total: number;
};
/**
 * Coletas valoradas de um cliente num mês ("AAAA-MM"), da mais antiga para a
 * mais nova, com a soma de peso, resíduo, frete e total. Coletas ainda sem
 * valores não entram nas linhas e são apenas contadas em `pending`.
 */
export function monthlyStatement<
  T extends {
    client_id: string;
    performed_on: string;
    created_at: string;
    weight_kg: number;
    values: StatementValues | null | undefined;
  },
>(memories: T[], clientId: string, month: string) {
  const inMonth = memories.filter(
    (m) => m.client_id === clientId && m.performed_on.startsWith(month + "-"),
  );
  const rows = inMonth
    .filter((m): m is T & { values: StatementValues } => !!m.values)
    .sort(
      (a, b) =>
        a.performed_on.localeCompare(b.performed_on) || a.created_at.localeCompare(b.created_at),
    );
  const sum = (pick: (m: (typeof rows)[number]) => number, digits: number) =>
    Math.round(rows.reduce((total, m) => total + pick(m), 0) * 10 ** digits) / 10 ** digits;
  return {
    rows,
    pending: inMonth.length - rows.length,
    totals: {
      weightKg: sum((m) => m.weight_kg, 3),
      residueTotal: sum((m) => m.values.residue_total, 2),
      freight: sum((m) => m.values.freight, 2),
      total: sum((m) => m.values.total, 2),
    },
  };
}
