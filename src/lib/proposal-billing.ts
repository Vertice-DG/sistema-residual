import type { PriceItem, PriceGroup, WasteContent } from "./proposals";
export function minimumUnits(item: PriceItem) {
  const unit = item.unit.toLowerCase(),
    minimum = (item.minimum ?? "").trim().toLowerCase();
  const weight = unit === "kg" || unit === "tonelada";
  if (!minimum) return weight && unit === "kg" ? 1000 : 1;
  const match = minimum.match(
    /^(\d+(?:\.\d{3})*(?:,\d+)?)\s*(kg|quilos?|toneladas?|t|caçambas?|viagens|viagem|m³|unidades?|litros?|tambor(?:es)?|mês|meses)?$/,
  );
  if (!match) return null;
  const amount = Number(match[1].replace(/\./g, "").replace(",", ".")),
    basis = match[2] || unit;
  if (weight && /^(kg|quilo|t)/.test(basis))
    return (amount * (basis.startsWith("t") ? 1000 : 1)) / (unit === "kg" ? 1 : 1000);
  return (unit === "tambor" && basis === "tambores") || basis === unit || basis === unit + "s" || (unit === "viagem" && basis === "viagens") || (unit === "mês" && basis === "meses") ? amount : null;
}
export const isFreight = (i: PriceItem) =>
  i.freight ?? /\b(frete|transporte)\b/i.test(i.description);
export function priceRowSection(item: PriceItem) {
  if (isFreight(item)) return 1;
  return item.freightIncluded ? 2 : 0;
}
export function priceSets(items: PriceItem[]) {
  const sets = new Map<string | undefined, PriceItem[]>();
  for (const item of items) {
    const set = sets.get(item.setId);
    if (set) set.push(item);
    else sets.set(item.setId, [item]);
  }
  return Array.from(sets.values(), set => set.sort((a, b) => priceRowSection(a) - priceRowSection(b)));
}
export function orderedPriceItems(items: PriceItem[]) {
  return priceSets(items).flat();
}
/** Fretes do mesmo grupo são cumulativos. Qualquer valor indefinido exige conferência. */
export function freightTotal(items: PriceItem[]): number | null {
  let cents = 0;
  for (const freight of items.filter(isFreight)) {
    const units = minimumUnits(freight);
    if (units === null || freight.price == null || !Number.isFinite(freight.price) || freight.price < 0) return null;
    cents += Math.round(freight.price * units * 100);
  }
  return cents / 100;
}
export function billingLines(group: PriceGroup) {
  return priceSets(group.items).flatMap(items => billingSetLines(items));
}
function billingSetLines(items: PriceItem[]) {
  const groupShipping = freightTotal(items);
  return items.filter(item => !isFreight(item)).map(item => {
    const shipping = item.freightIncluded ? 0 : groupShipping;
    const units = minimumUnits(item);
    const base = units !== null && item.price != null ? units * item.price : null;
    return { item, units, base, shipping, total: base !== null && shipping !== null ? base + shipping : null };
  });
}
export function executionDays(w: WasteContent) {
  if (!w.payment_terms?.trim()) return Number.isInteger(w.due_days) ? w.due_days : null;
  const terms = w.payment_terms.toLocaleLowerCase("pt-BR");
  const matches = [...terms.matchAll(/(\d+)\s+dias?\s+(?:corridos\s+)?após\s+(?:a\s+)?execução/g)];
  return matches.length === 1 && (terms.match(/\d+\s+dias?/g) || []).length === 1
    ? Number(matches[0][1])
    : null;
}
