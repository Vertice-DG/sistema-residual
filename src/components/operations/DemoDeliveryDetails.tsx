import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DeliveryReview } from "./DeliveryReview";
import { loadDemoOrder, type DemoOrder } from "@/lib/demo-orders";

export function DemoDeliveryDetails({
  order,
  contract = false,
  onClose,
}: {
  order: DemoOrder;
  contract?: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate(),
    qc = useQueryClient();
  const key = ["demo-delivery", order.source.id];
  const state = useQuery({
    queryKey: key,
    queryFn: () => loadDemoOrder(order),
    refetchOnMount: "always",
  });
  if (state.isError) return <p role="alert">Não foi possível carregar a ficha de teste.</p>;
  if (!state.data) return <p>Carregando ficha…</p>;
  return (
    <DeliveryReview
      source={order.source}
      tab={contract ? "Contratos" : "Operacional"}
      record={state.data}
      setDetails={(open) => {
        if (!open) onClose();
      }}
      update={(value) => {
        qc.setQueryData(key, value);
        void qc.invalidateQueries({queryKey:["demo-delivery","pending-list"]});
        void qc.invalidateQueries({ queryKey: ["operational-queue"] });
      }}
      operational={() => {
        onClose();
        void navigate({ to: "/operacional", search: true });
      }}
    />
  );
}
