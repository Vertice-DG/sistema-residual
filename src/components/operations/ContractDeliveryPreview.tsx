import { useQuery, useQueryClient } from "@tanstack/react-query";
import { table } from "@/lib/company";
import { readDelivery } from "@/lib/delivery-review";
import { DeliveryReview } from "./DeliveryReview";

export function ContractDeliveryPreview({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient(),
    key = ["contract-delivery-preview", id];
  const record = useQuery({ queryKey: key, queryFn: () => readDelivery("contract-" + id) });
  const source = useQuery({
    queryKey: ["delivery-proposal", id],
    queryFn: async () => {
      const { data, error } = await table("proposals").select("*").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });
  if (record.isError || source.isError)
    return <p role="alert">Não foi possível carregar a entrega.</p>;
  if (!record.data || !source.data) return <p>Carregando entrega…</p>;
  return (
    <DeliveryReview
      source={source.data}
      storageId={"contract-" + id}
      tab="Operacional"
      record={record.data}
      setDetails={(open) => {
        if (!open) onClose();
      }}
      operational={onClose}
      update={(value) => {
        qc.setQueryData(key, value);
        void qc.invalidateQueries({ queryKey: ["operational-queue"] });
      }}
    />
  );
}
