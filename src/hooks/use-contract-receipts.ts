import { useQuery } from "@tanstack/react-query";
import { readReceipts } from "@/lib/receipt-store";
import { matchesCustomerMode, type DataMode } from "@/lib/test-customers";

// Lista e sino compartilham as mesmas consultas e invalidações de baixa.
export function useContractReceipts(scope: string, mode: DataMode = "real") {
  const list = useQuery({
    queryKey: ["contract-receipts", scope],
    queryFn: () => readReceipts(scope),
    enabled: !!scope,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const includeLocalTests = scope !== "demo-dec10" && mode !== "real";
  const localTests = useQuery({
    queryKey: ["contract-receipts", "demo-dec10"],
    queryFn: () => readReceipts("demo-dec10"),
    enabled: !!scope && includeLocalTests,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const localRows = includeLocalTests ? (localTests.data ?? []) : [];
  const accountRows = (list.data ?? []).filter(
    (r) => scope === "demo-dec10" || matchesCustomerMode(r.client_name, mode),
  );
  return {
    rows: [...accountRows, ...localRows],
    localIds: new Set(localRows.map((r) => r.id)),
    isLoading: list.isLoading || (includeLocalTests && localTests.isLoading),
    error: list.error || (includeLocalTests ? localTests.error : null),
  };
}
