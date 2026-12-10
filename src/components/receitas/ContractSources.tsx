import { filterCustomerMode, type DataMode } from "@/lib/test-customers";
import { demoRevenueSource } from "@/lib/demo-orders";
import { browserReceiptPreview } from "@/lib/receipt-store";
import { useQuery } from "@tanstack/react-query";
import { table } from "@/lib/company";
import type { RevenueSource } from "@/lib/contract-receipts";
import { ReceiptList } from "./ContractRevenue";
import type { DueAlertFocus } from "@/lib/finance-alerts";
async function sources(
  page: number,
  mode: DataMode,
): Promise<{ rows: RevenueSource[]; more: boolean }> {
  const from = page * 25;
  if (!browserReceiptPreview) {
    const { data, error } = await filterCustomerMode(
      table("receipt_contract_sources").select("*"),
      mode,
    )
      .order("year", { ascending: false })
      .order("number", { ascending: false })
      .range(from, from + 25);
    if (error) throw error;
    return { rows: data.slice(0, 25), more: data.length > 25 };
  }
  const { data: refs, error } = await filterCustomerMode(
    table("contract_register").select("proposal_id,number"),
    mode,
  )
    .neq("status", "assinatura")
    .order("created_at", { ascending: false })
    .order("proposal_id")
    .range(from, from + 25);
  if (error) throw error;
  if (!refs.length) return { rows: [], more: false };
  const pageRefs = refs.slice(0, 25);
  const ids = pageRefs.map((r: { proposal_id: string }) => r.proposal_id);
  const [proposals, bills] = await Promise.all([
    table("proposals")
      .select("id,number,year,client_id,client_name,template,content")
      .in("id", ids),
    table("approved_billing").select("*").in("id", ids),
  ]);
  if (proposals.error || bills.error) throw proposals.error || bills.error;
  const rows = pageRefs.flatMap((ref: { proposal_id: string; number: string }) => {
    const p = proposals.data.find((row: { id: string }) => row.id === ref.proposal_id);
    const b = bills.data.find((row: { id: string }) => row.id === ref.proposal_id);
    return p
      ? [
          {
            ...p,
            ...b,
            contract_number: ref.number,
            base_date: b?.base_date ?? null,
            exchanges: b?.exchanges ?? [],
          },
        ]
      : [];
  });
  return { rows, more: refs.length > 25 };
}
export function ContractSources({
  scope,
  mode,
  focus,
  client,
}: {
  scope: string;
  mode: DataMode;
  focus?: DueAlertFocus;
  client?: string;
}) {
  const query = useQuery({
    queryKey: ["receipt-contract-sources", scope, mode],
    queryFn: async () => {
      const result: RevenueSource[] = mode === "real" ? [] : [demoRevenueSource()];
      for (let page = 0; ; page++) {
        const batch = await sources(page, mode);
        result.push(...batch.rows);
        if (!batch.more) return result;
      }
    },
  });
  return (
    <ReceiptList
      scope={scope}
      mode={mode}
      focus={focus}
      client={client}
      contracts={query.data}
      contractsLoading={query.isLoading}
      contractsError={query.error?.message}
    />
  );
}
