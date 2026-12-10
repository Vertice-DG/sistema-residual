import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { FinanceAccount } from "@/lib/enterprise-finance";
const table = () => supabase.from("enterprise_finance_accounts" as any) as any;
export function useFinanceAccounts(enabled = true) {
  const { user, hasPermission } = useAuth();
  const qc = useQueryClient();
  const key = ["enterprise-finance-accounts", user?.id];
  const query = useQuery({
    queryKey: key,
    enabled: enabled && !!user && hasPermission("finance"),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const sync = await (supabase.rpc as any)("sync_finance_recurrences");
      if (sync.error) throw new Error(sync.error.message);
      if (Number(sync.data) > 0)
        void qc.invalidateQueries({ queryKey: ["finance-card-purchases"] });
      const all: FinanceAccount[] = [];
      for (let offset = 0; ; offset += 500) {
        const result = await table()
          .select("*")
          .order("due_on")
          .order("id")
          .range(offset, offset + 499);
        if (result.error) throw result.error;
        all.push(...result.data);
        if (result.data.length < 500) break;
      }
      return all;
    },
  });
  const save = useMutation({
    mutationFn: async ({
      old,
      values,
    }: {
      old?: FinanceAccount;
      values: Partial<FinanceAccount>;
    }) => {
      const result = old
        ? await table()
            .update(values)
            .eq("id", old.id)
            .eq("updated_at", old.updated_at)
            .select("id")
        : await table().insert(values).select("id");
      if (result.error) throw result.error;
      if (!result.data?.length)
        throw new Error(
          "Este lançamento mudou em outra sessão. Atualize e revise antes de salvar.",
        );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const savePayable = useMutation({
    mutationFn: async ({
      values,
      old,
      repeat,
      parts,
      requestId,
      color,
    }: {
      values: Partial<FinanceAccount>;
      old?: FinanceAccount;
      repeat: import("@/lib/finance-recurrence").InlineRecurrence;
      parts?: number;
      requestId?: string;
      color: string;
    }) => {
      const { data, error } = await (supabase.rpc as any)("save_payable_with_category", {
        payload: values,
        target_id: old?.id || null,
        expected_updated_at: old?.updated_at || null,
        repeat_options: repeat,
        parts: parts ?? null,
        request_id: requestId ?? null,
        category_color: color,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ["finance_categories"] }),
        qc.invalidateQueries({ queryKey: ["finance-recurrences"] }),
      ]),
  });
  return { ...query, save, savePayable };
}
