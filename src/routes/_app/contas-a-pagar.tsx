import { createFileRoute } from "@tanstack/react-router";
import { EnterpriseFinance } from "@/components/EnterpriseFinance";
import { dueAlertFocus, type DueAlertFocus } from "@/lib/finance-alerts";

export const Route = createFileRoute("/_app/contas-a-pagar")({
  validateSearch: (search: Record<string, unknown>): { status?: DueAlertFocus | "urgent" } => ({
    status: search.status === "urgent" ? "urgent" : dueAlertFocus(search.status),
  }),
  component: PayablesPage,
});

function PayablesPage() {
  const { status } = Route.useSearch();
  return <EnterpriseFinance kind="payable" focus={status} />;
}
