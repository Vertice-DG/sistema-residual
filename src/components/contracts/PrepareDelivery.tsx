import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PlanForm } from "@/components/operations/DeliveryReview";
import { deliveryPlan, dispatchContract } from "@/lib/contract-delivery";
import { table } from "@/lib/company";
import type { ContractRecord } from "./contract-status";

export function PrepareDelivery({ row }: { row: ContractRecord }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const qc = useQueryClient(),
    navigate = useNavigate();
  const saved = useQuery({
    queryKey: ["contract-delivery", row.proposal_id],
    queryFn: () => deliveryPlan(row.proposal_id),
  });
  const source = useQuery({
    queryKey: ["delivery-proposal", row.proposal_id],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await table("proposals")
        .select("*")
        .eq("id", row.proposal_id)
        .single();
      if (error) throw error;
      return data;
    },
  });
  if (!row.customer_signer) return null;
  return (
    <>
      <Button
        size="sm"
        disabled={saved.isPending || saved.isError}
        onClick={() => (saved.data ? void navigate({ to: "/operacional" }) : setOpen(true))}
      >
        {saved.data ? "Ver entrega no operacional" : "Preparar ficha de entrega"}
      </Button>
      {saved.isError && <p role="alert">Não foi possível consultar a ficha de entrega.</p>}
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Preparar ficha de entrega</DialogTitle>
          <DialogDescription>
            {row.client_name} · {row.number}
          </DialogDescription>
          {source.isError ? (
            <p role="alert">Não foi possível carregar a proposta.</p>
          ) : source.data ? (
            <PlanForm
              source={source.data}
              busy={busy}
              onSave={async (plan) => {
                setBusy(true);
                setError("");
                try {
                  await dispatchContract(row.proposal_id, plan);
                  await Promise.all(
                    [
                      ["contract-delivery"],
                      ["pending-contract-deliveries"],
                      ["operational-queue"],
                    ].map((queryKey) => qc.invalidateQueries({ queryKey })),
                  );
                  setOpen(false);
                  void navigate({ to: "/operacional" });
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : (
            <p>Carregando proposta…</p>
          )}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
