import { useCreditCards } from "@/hooks/use-credit-cards";
import { useFinanceAccounts } from "@/hooks/use-finance-accounts";
import { aggregateCardInvoices } from "@/lib/credit-cards";
import { urgentPayables } from "@/lib/finance-access";
import { useFinanceToday } from "@/hooks/use-finance-today";
import { summarizeDueAlerts } from "@/lib/finance-alerts";

// Fonte única dos avisos: faturas entram pelo saldo em aberto, nunca compra a compra.
export function usePayableAlerts(enabled = true) {
  const accounts = useFinanceAccounts(enabled);
  const credit = useCreditCards(enabled);
  const today = useFinanceToday();
  const items = enabled
    ? [
        ...(accounts.data || []).filter((a) => !a.credit_card_id),
        ...aggregateCardInvoices(accounts.data || [], credit.cards.data || []).map((r) => ({
          id: r.id,
          kind: r.kind,
          description: r.description,
          counterparty: r.counterparty,
          amount_cents: r.amountCents - (r.paidCents || 0),
          due_on: r.dueOn!,
          settled_on: r.settledOn,
          deleted_at: null,
        })),
      ]
    : [];
  const urgent = urgentPayables(items, today);
  return {
    urgent,
    summary: summarizeDueAlerts(
      items
        .filter((a) => a.kind === "payable" && !a.deleted_at)
        .map((a) => ({
          dueOn: a.due_on,
          settledOn: a.settled_on,
          amountCents: Number(a.amount_cents),
        })),
      today,
    ),
    today,
    overdueCount: urgent.filter((a) => a.due_on < today).length,
    dueTodayCount: urgent.filter((a) => a.due_on === today).length,
    totalCents: urgent.reduce((sum, a) => sum + Number(a.amount_cents), 0),
    isLoading: enabled && (accounts.isLoading || credit.cards.isLoading),
    isFetching: accounts.isFetching || credit.cards.isFetching,
    error: enabled ? accounts.error || credit.cards.error : null,
    refetch: () => Promise.all([accounts.refetch(), credit.cards.refetch()]),
  };
}
