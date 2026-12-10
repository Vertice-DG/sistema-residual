export type CommercialContract = {
  proposal_id: string;
  client_name: string;
  customer_signed_on: string | null;
  residual_signed_on: string | null;
};
export type ClosedContract = { proposalId: string; client: string; closedOn: string };
export type CommercialSummary = {
  awaiting: number;
  awaitingExpired: number;
  closedThisMonth: ClosedContract[];
};

// Situação exibida da proposta, como `displayStatus` em proposals.ts.
type ProposalSituation = "rascunho" | "enviada" | "vencida" | "aprovada" | "recusada";

// Aguardando aprovação = enviadas ao cliente (a tela de propostas também conta as de
// validade vencida em "Aguardando"). Contrato fechado = as duas partes assinaram; a
// data de fechamento é a da última assinatura, e conta no mês de `today` (AAAA-MM-DD).
export function summarizeCommercial(
  situations: ProposalSituation[],
  contracts: CommercialContract[],
  today: string,
): CommercialSummary {
  const expired = situations.filter((s) => s === "vencida").length;
  const month = today.slice(0, 7);
  const closedThisMonth = contracts
    .flatMap((c) => {
      if (!c.customer_signed_on || !c.residual_signed_on) return [];
      const closedOn =
        c.customer_signed_on > c.residual_signed_on ? c.customer_signed_on : c.residual_signed_on;
      return closedOn.slice(0, 7) === month
        ? [{ proposalId: c.proposal_id, client: c.client_name, closedOn: closedOn.slice(0, 10) }]
        : [];
    })
    .sort((a, b) => b.closedOn.localeCompare(a.closedOn));
  return {
    awaiting: situations.filter((s) => s === "enviada").length + expired,
    awaitingExpired: expired,
    closedThisMonth,
  };
}
