import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { matchesCustomerMode } from "@/lib/test-customers";
import { table } from "@/lib/company";
import { supabase } from "@/integrations/supabase/client";
import type { AdvisoryEntry, AdvisoryReport, ReportListItem } from "@/lib/advisory";
export async function advisoryRpc<T>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw Error(error.message);
  return data as T;
}
export function useAdvisoryReports() {
  const { user, loading, isClient, hasPermission } = useAuth(),
    mode = useDataSource()?.mode ?? "real";
  return useQuery({
    queryKey: ["advisory-reports", user?.id, mode],
    enabled: !!user && !loading && !isClient && hasPermission("advisory"),
    queryFn: async () => {
      const result: ReportListItem[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error } = await table("advisory_report_list")
          .select("*")
          .order("client_name")
          .order("year", { ascending: false })
          .order("id")
          .range(start, start + 499);
        if (error) throw Error(error.message);
        result.push(
          ...data.filter((r: ReportListItem) => matchesCustomerMode(r.client_name, mode)),
        );
        if (data.length < 500) return result;
      }
    },
    refetchOnWindowFocus: true,
  });
}
export function useAdvisoryReport(id?: string) {
  const { user, loading, isClient, hasPermission } = useAuth();
  return useQuery({
    queryKey: ["advisory-report", user?.id, id],
    enabled: !!user && !!id && !loading && !isClient && hasPermission("advisory"),
    queryFn: async () => {
      const { data, error } = await table("advisory_reports").select("*").eq("id", id).single();
      if (error) throw Error(error.message);
      return data as AdvisoryReport;
    },
  });
}
export function useAdvisoryEntries(id?: string) {
  const { user, loading, isClient, hasPermission } = useAuth();
  return useQuery({
    queryKey: ["advisory-entries", user?.id, id],
    enabled: !!user && !!id && !loading && !isClient && hasPermission("advisory"),
    queryFn: async () => {
      const entries: AdvisoryEntry[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error } = await table("advisory_entries")
          .select("*")
          .eq("report_id", id)
          .order("month")
          .order("position")
          .order("id")
          .range(start, start + 499);
        if (error) throw Error(error.message);
        entries.push(...data);
        if (data.length < 500) return entries;
      }
    },
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });
}
