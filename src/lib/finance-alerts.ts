export const dueAlertLabels = {
  overdue: "Vencidas",
  today: "Vencem hoje",
  upcoming: "Próximos 7 dias",
} as const;
export type DueAlertFocus = keyof typeof dueAlertLabels;
export function dueAlertFocus(value: unknown): DueAlertFocus | undefined {
  return value === "overdue" || value === "today" || value === "upcoming" ? value : undefined;
}

export function financeToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function alertWindowEnd(today: string) {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}
type DueRow = {
  dueOn: string | null;
  settledOn: string | null;
  amountCents: number;
  paidCents?: number;
  provisional?: boolean;
};
export function dueAlertBucket(row: DueRow, today: string): DueAlertFocus | null {
  const due = row.dueOn;
  if (row.settledOn || row.provisional || !due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const date = new Date(`${due}T12:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== due) return null;
  const remaining = Number(row.amountCents) - Number(row.paidCents || 0);
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  return due < today
    ? "overdue"
    : due === today
      ? "today"
      : due <= alertWindowEnd(today)
        ? "upcoming"
        : null;
}
export function summarizeDueAlerts(rows: DueRow[], today: string) {
  const result = {
    overdue: { count: 0, cents: 0 },
    today: { count: 0, cents: 0 },
    upcoming: { count: 0, cents: 0 },
  };
  for (const row of rows) {
    const bucket = dueAlertBucket(row, today);
    if (!bucket) continue;
    result[bucket].count++;
    result[bucket].cents += Number(row.amountCents) - Number(row.paidCents || 0);
  }
  return result;
}
export type DueAlertSummary = ReturnType<typeof summarizeDueAlerts>;
export const receiptDueRow = (r: {
  due_on: string;
  paid_on: string | null;
  amount_cents: number;
}) => ({
  dueOn: r.due_on,
  settledOn: r.paid_on,
  amountCents: r.amount_cents,
});
// "Quem está me devendo": parcelas em atraso agrupadas por cliente, maior valor primeiro.
export function receivablesByClient(
  rows: { client_name: string; due_on: string; paid_on: string | null; amount_cents: number }[],
  today: string,
) {
  const groups = new Map<string, { client: string; count: number; cents: number }>();
  for (const r of rows) {
    if (dueAlertBucket(receiptDueRow(r), today) !== "overdue") continue;
    const client = r.client_name?.trim() || "Sem cliente";
    const group = groups.get(client) ?? { client, count: 0, cents: 0 };
    group.count++;
    group.cents += Number(r.amount_cents);
    groups.set(client, group);
  }
  return [...groups.values()].sort((a, b) => b.cents - a.cents);
}
