import { isFreight, minimumUnits, priceSets } from "./proposal-billing";
import {
  isWaste,
  type Proposal,
  type WasteContent,
  type ConsultingContent,
  type PriceItem,
} from "./proposals";

export type RevenueSource = Pick<
  Proposal,
  "id" | "number" | "year" | "client_id" | "client_name" | "template" | "content"
> & {
  base_date: string | null;
  pickup_day: string | null;
  contract_number?: string | null;
  exchanges: { id: string; day: string; amount: number }[];
};
export type Charge = {
  id: string;
  label: string;
  unit: string;
  rate: number | null;
  minimum: number | null;
  set: string;
  freight: boolean;
  included?: boolean;
  minimumText?: string;
};
export type ReceiptLine = {
  label: string;
  unit: string;
  quantity: number;
  billed: number;
  rate: number;
  cents: number;
};
export type Receipt = {
  id: string;
  proposal_id: string;
  client_id: string | null;
  client_name: string;
  contract_number: string;
  service_on: string;
  due_on: string;
  paid_on: string | null;
  amount_cents: number;
  lines: ReceiptLine[];
  terms: string;
  method: string;
  pix: string;
  created_at: string;
};
export function chargesFor(p: RevenueSource) {
  const rows: Charge[] = [];
  function addItem(i: PriceItem, set: string, label: string) {
    rows.push({
      id: i.id,
      label: [label, i.description || "Item"].filter(Boolean).join(" · "),
      unit: i.unit,
      rate: i.price,
      minimum: i.minimum?.trim() ? minimumUnits(i) : null,
      minimumText: i.minimum,
      set,
      freight: isFreight(i),
      included: i.freightIncluded,
    });
  }
  if (isWaste(p.template)) {
    const c = p.content as WasteContent;
    if (c.charge_mode !== "standby")
      for (const group of c.groups) {
        for (const items of priceSets(group.items))
          for (const item of items) {
            if (/\btroca\b/i.test(item.description)) continue;
            addItem(item, group.id + "/" + (item.setId || ""), group.title);
          }
      }
    if (c.charge_mode === "standby" || c.charge_mode === "combined") {
      rows.push({
        id: "standby",
        label: "Permanência da carreta",
        unit: "dia",
        rate: c.standby_rate ?? null,
        minimum: 1,
        set: "standby",
        freight: false,
      });
      if (c.charge_mode === "standby") for (const i of c.freights ?? []) addItem(i, "standby", "");
    }
  } else {
    const c = p.content as ConsultingContent;
    rows.push({
      id: "monthly",
      label: "Mensalidade",
      unit: "mês",
      rate: c.monthly_price,
      minimum: 1,
      set: "monthly",
      freight: false,
    });
    for (const i of c.freights ?? []) addItem(i, "monthly", "");
  }
  for (const x of p.exchanges ?? [])
    rows.push({
      id: x.id,
      label: "Troca · " + x.day,
      unit: "troca",
      rate: x.amount,
      minimum: 1,
      set: x.id,
      freight: false,
    });
  return rows;
}
export function measureCharges(rows: Charge[], quantities: Record<string, string>) {
  const active = new Set(
    rows.filter((r) => !r.freight && !r.included && Number(quantities[r.id]) > 0).map((r) => r.set),
  );
  const lines: ReceiptLine[] = [];
  for (const r of rows) {
    const raw = quantities[r.id];
    const onlyFreight = r.freight && !rows.some((other) => other.set === r.set && !other.freight);
    if (r.freight && !onlyFreight && !active.has(r.set)) continue;
    const quantity =
      raw === undefined && r.freight && active.has(r.set) ? (r.minimum ?? 1) : Number(raw || 0);
    if (quantity === 0) continue;
    if (!Number.isFinite(quantity) || quantity < 0)
      throw Error("Confira a quantidade de " + r.label);
    if (r.rate == null) throw Error("O valor de " + r.label + " está a combinar na proposta.");
    const billed = Math.max(quantity, r.minimum ?? 0);
    const cents = Math.round(billed * r.rate * 100);
    if (!Number.isSafeInteger(cents) || cents < 0) throw Error("Confira o valor de " + r.label);
    lines.push({ label: r.label, unit: r.unit, quantity, billed, rate: r.rate, cents });
  }
  return lines;
}
export const receiptState = (r: Receipt, today: string) =>
  r.paid_on ? "Recebido" : r.due_on < today ? "Em atraso" : "A receber";
export function elapsedDays(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}
