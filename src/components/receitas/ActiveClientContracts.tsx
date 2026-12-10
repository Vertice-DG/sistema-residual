import { browserReceiptPreview } from "@/lib/receipt-store";
import { useQuery } from "@tanstack/react-query";
import { table } from "@/lib/company";
import { shortDate } from "@/lib/proposals";
import { useAuth } from "@/hooks/use-auth";
export function ActiveClientContracts() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["client-active-receipt-contracts", user?.id],
    queryFn: async () => {
      if (browserReceiptPreview) return [];
      const { data, error } = await table("client_active_receipt_contracts")
        .select("*")
        .order("ends_on");
      if (error) throw error;
      return data as { number: string; starts_on: string; ends_on: string; subject: string }[];
    },
  });
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Contratos ativos</h2>
      {query.error ? (
        <p role="alert">{query.error.message}</p>
      ) : query.isLoading ? (
        "Carregando…"
      ) : query.data?.length ? (
        query.data.map((c) => (
          <div key={c.number} className="rounded-lg border p-3 text-sm">
            <strong>{c.number}</strong> · {c.subject}
            <p>
              Vigência de {shortDate(c.starts_on)} até {shortDate(c.ends_on)}
            </p>
          </div>
        ))
      ) : (
        <p>Nenhum contrato ativo.</p>
      )}
    </section>
  );
}
