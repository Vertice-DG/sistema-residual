import { useQueries, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { matchesCustomerMode, type DataMode } from "@/lib/test-customers";
import { table } from "@/lib/company";
import { supabase } from "@/integrations/supabase/client";
import type { AdvisoryEntry, AdvisoryReport, ReportListItem } from "@/lib/advisory";
import type { DashboardInput } from "@/lib/advisory-dashboard";
export async function advisoryRpc<T>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw Error(error.message);
  return data as T;
}
// `only` fixa o modo de dados (o painel usa sempre os dados reais).
export function useAdvisoryReports(only?: DataMode) {
  const { user, loading, isClient, hasPermission } = useAuth(),
    selected = useDataSource()?.mode ?? "real",
    mode = only ?? selected;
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

async function fetchReport(id: string) {
  const { data, error } = await table("advisory_reports").select("*").eq("id", id).single();
  if (error) throw Error(error.message);
  return data as AdvisoryReport;
}
async function fetchEntries(id: string) {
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
}
// Painel: relatório mais recente de cada cliente, com as mesmas chaves de cache
// das telas da Assessoria (abrir o painel aquece o relatório e vice-versa).
export function useAdvisoryDashboard(items: ReportListItem[]) {
  const { user, loading, isClient, hasPermission } = useAuth();
  const enabled = !!user && !loading && !isClient && hasPermission("advisory");
  const latest = [
    ...items
      .reduce((map, item) => {
        const current = map.get(item.client_id);
        if (!current || item.year > current.year) map.set(item.client_id, item);
        return map;
      }, new Map<string, ReportListItem>())
      .values(),
  ];
  const reports = useQueries({
    queries: latest.map((item) => ({
      queryKey: ["advisory-report", user?.id, item.id],
      enabled,
      queryFn: () => fetchReport(item.id),
    })),
  });
  const entries = useQueries({
    queries: latest.map((item) => ({
      queryKey: ["advisory-entries", user?.id, item.id],
      enabled,
      queryFn: () => fetchEntries(item.id),
      refetchOnWindowFocus: true,
    })),
  });
  const all = [...reports, ...entries];
  const inputs: DashboardInput[] = latest.flatMap((item, i) => {
    const report = reports[i]?.data,
      list = entries[i]?.data;
    return report && list ? [{ report, clientName: item.client_name, entries: list }] : [];
  });
  return {
    latest,
    inputs,
    isPending: all.some((q) => q.isPending),
    error: all.find((q) => q.error)?.error ?? null,
    refetch: () => all.forEach((q) => q.refetch()),
  };
}
