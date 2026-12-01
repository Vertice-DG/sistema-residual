import { recurrenceDue } from "./finance-recurrence";

export function payableInstallments(totalCents: number, count: number, firstDue: string) {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0 || totalCents > 1_000_000_000_000)
    throw new Error("Informe um valor total válido.");
  if (!Number.isInteger(count) || count < 2 || count > 120 || totalCents < count)
    throw new Error("Informe de 2 a 120 parcelas, com pelo menos R$ 0,01 por parcela.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue) || recurrenceDue(firstDue, "monthly", 0) !== firstDue)
    throw new Error("Informe a data do primeiro vencimento.");
  const base = Math.floor(totalCents / count),
    remainder = totalCents % count;
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    amountCents: base + (index < remainder ? 1 : 0),
    dueOn: recurrenceDue(firstDue, "monthly", index),
  }));
}

export function payableWeek(today: string) {
  const day = new Date(`${today}T12:00:00`);
  const monday = new Date(day);
  monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: iso(monday), to: iso(sunday) };
}
export function matchesPayableStatus(
  row: { dueOn: string | null; settledOn: string | null },
  status: string,
  today: string,
) {
  const week = payableWeek(today);
  return (
    status === "all" ||
    (status === "open" && !row.settledOn) ||
    (status === "settled" && !!row.settledOn) ||
    (status === "overdue" && !row.settledOn && !!row.dueOn && row.dueOn < today) ||
    (status === "urgent" && !row.settledOn && !!row.dueOn && row.dueOn <= today) ||
    (status === "today" && !row.settledOn && row.dueOn === today) ||
    (status === "week" &&
      !row.settledOn &&
      !!row.dueOn &&
      row.dueOn >= week.from &&
      row.dueOn <= week.to)
  );
}
