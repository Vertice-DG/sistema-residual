/**
 * Fim de vigência sugerido para seguir pela proposta: o início mais o prazo
 * em meses (12 quando a proposta não diz), menos um dia. Datas em AAAA-MM-DD.
 */
export function suggestedEnd(start: string, termMonths: number | null): string {
  const [y, m, d] = start.split("-").map(Number);
  const months = termMonths && termMonths > 0 ? termMonths : 12;
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay) - 1);
  return target.toISOString().slice(0, 10);
}
