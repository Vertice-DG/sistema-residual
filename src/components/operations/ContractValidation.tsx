import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ArrowUp, ArrowDown, FileText, MapPin, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { table } from "@/lib/company";
import { commercialRpc } from "@/lib/commercial-clients";
import { pendingContractDeliveries } from "@/lib/contract-delivery";
import { contractPreview } from "@/lib/independent-contract";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { useDataSource } from "@/hooks/use-data-source";
import { filterCustomerMode, matchesCustomerMode } from "@/lib/test-customers";
import { deliveryAddress, type DeliveryPlan } from "@/lib/delivery-review";
import { todayIso } from "@/lib/proposals";
import type { RevenueSource } from "@/lib/contract-receipts";
import { PlanForm } from "./DeliveryReview";
import { buildSlipPdf, emptySlip } from "@/lib/operational-slip";

type Entry = {
  proposal_id: string;
  contract_number: string;
  client_name: string;
  subject: string;
  document_hash: string;
  plan: DeliveryPlan;
  revision: number;
  route_position: number;
  delivered: boolean;
};
export function ContractValidation({ initialId }: { initialId?: string }) {
  const [selected, setSelected] = useState(initialId || ""),
    mode = useDataSource()?.mode ?? "real";
  const query = useQuery({
    queryKey: ["pending-contract-deliveries"],
    queryFn: pendingContractDeliveries,
    refetchInterval: 15000,
  });
  const rows = query.data?.filter((c) => matchesCustomerMode(c.client_name, mode)) ?? [];
  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-semibold">Contratos para validar</h2>
        <p className="text-sm text-muted-foreground">
          Confira o contrato, confirme o endereço e programe a entrega. Contratos anexados chegam
          diretamente; os demais chegam após a assinatura do cliente.
        </p>
      </div>
      {query.isPending && <p>Carregando contratos…</p>}
      {query.isError && (
        <p role="alert">
          Não foi possível carregar a fila.{" "}
          <Button variant="outline" onClick={() => query.refetch()}>
            Tentar novamente
          </Button>
        </p>
      )}
      {!query.isPending && !query.isError && !rows.length && (
        <p className="rounded-xl border p-4">Nenhum contrato aguardando validação.</p>
      )}
      <ul className="divide-y rounded-xl border bg-card">
        {rows.map((r) => (
          <li key={r.proposal_id}>
            <button
              className="flex w-full items-center gap-3 p-4 text-left hover:bg-muted/30"
              onClick={() => setSelected(r.proposal_id)}
            >
              <span className="min-w-0 flex-1">
                <span className="text-xs text-muted-foreground">
                  Contrato {r.number} ·{" "}
                  {r.document_kind === "attached" ? "PDF anexado" : "Cliente assinou"}
                </span>
                <strong className="block">{r.client_name}</strong>
                <span className="text-sm text-muted-foreground">{r.subject}</span>
              </span>
              <span className="text-xs font-semibold text-primary">Validar entrega</span>
              <ChevronRight className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      {selected && <ValidationDialog id={selected} onClose={() => setSelected("")} />}
    </section>
  );
}
function ValidationDialog({
  id,
  entry,
  onClose,
}: {
  id: string;
  entry?: Entry;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [opened, setOpened] = useState(false),
    qc = useQueryClient();
  const { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const q = useQuery({
    queryKey: ["contract-validation", id],
    queryFn: async () => {
      const [source, { data: contract, error }] = await Promise.all([
        commercialRpc<RevenueSource & { registered_address?: string; service_address?: string }>(
          "contract_source",
          {
            target: id,
          },
        ),
        table("contract_register").select("*").eq("proposal_id", id).single(),
      ]);
      if (error) throw error;
      return { source, contract };
    },
  });
  async function open() {
    setBusy(true);
    try {
      openPdfPreview(await contractPreview(id, q.data!.contract.number));
      setOpened(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(plan: DeliveryPlan) {
    if (!q.data) return;
    setBusy(true);
    try {
      await commercialRpc("validate_contract_delivery", {
        target: id,
        expected_revision: entry?.revision ?? 0,
        expected_document: q.data.contract.document_hash,
        details: plan,
      });
      await Promise.all(
        [
          "pending-contract-deliveries",
          "delivery-itinerary",
          "operational-queue",
          "contract-register",
          "contract-delivery-plan",
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
      toast.success("Entrega validada e incluída no itinerário.");
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(v) => {
          if (!v && !busy) onClose();
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-auto sm:max-w-2xl">
          <DialogTitle>Validar contrato e entrega</DialogTitle>
          <DialogDescription>
            {q.data
              ? `Contrato ${q.data.contract.number} · ${q.data.source.client_name}`
              : "Carregando…"}
          </DialogDescription>
          {q.isError && <p role="alert">Não foi possível carregar o contrato.</p>}
          {q.data && (
            <div className="space-y-4">
              <Button variant="outline" disabled={busy} onClick={() => void open()}>
                <FileText />
                Conferir contrato em PDF
              </Button>
              {q.data.source.service_address && (
                <p className="rounded-lg bg-primary/5 p-3 text-sm">
                  <strong>Endereço indicado no contrato</strong>
                  <br />
                  {q.data.source.service_address}
                </p>
              )}
              {q.data.source.registered_address && (
                <div className="rounded-lg bg-muted/30 p-3 text-sm">
                  <strong>Endereço cadastrado do cliente</strong>
                  <p>{q.data.source.registered_address}</p>
                  <p className="text-xs text-muted-foreground">
                    Confirme abaixo o endereço onde a entrega deve acontecer.
                  </p>
                </div>
              )}
              {"equipment" in q.data.source.content && q.data.source.content.equipment && (
                <p className="text-sm">
                  Equipamento no contrato: <strong>{q.data.source.content.equipment}</strong>
                </p>
              )}
              {!opened && (
                <p className="text-sm text-muted-foreground">
                  Abra o contrato para conferir antes de liberar a entrega.
                </p>
              )}
              <PlanForm
                source={q.data.source}
                busy={busy || !opened}
                initial={entry?.plan}
                validation
                onSave={(p) => void save(p)}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
      {pdfPreviewDialog}
    </>
  );
}
export function DeliveryItinerary({ onDelivery }: { onDelivery: () => void }) {
  const [day, setDay] = useState(todayIso),
    [order, setOrder] = useState<Entry[] | null>(null),
    [editing, setEditing] = useState<Entry | null>(null),
    [busy, setBusy] = useState(false);
  const mode = useDataSource()?.mode ?? "real",
    qc = useQueryClient(),
    { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const q = useQuery({
    queryKey: ["delivery-itinerary", day, mode],
    refetchInterval: order ? false : 15000,
    queryFn: async () => {
      const { data, error } = await filterCustomerMode(
        table("delivery_itinerary").select("*"),
        mode,
      )
        .eq("plan->>date", day)
        .eq("delivered", false)
        .order("route_position")
        .order("plan->>time")
        .order("proposal_id");
      if (error) throw error;
      return data as Entry[];
    },
  });
  const rows = order ?? q.data ?? [];
  async function save() {
    setBusy(true);
    try {
      await commercialRpc("reorder_delivery_itinerary", {
        day,
        ordered_ids: rows.map((r) => r.proposal_id),
        expected_versions: Object.fromEntries(rows.map((r) => [r.proposal_id, r.revision])),
      });
      setOrder(null);
      await qc.invalidateQueries({ queryKey: ["delivery-itinerary"] });
      toast.success("Ordem do itinerário salva.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pdf(e: Entry) {
    try {
      const blob = await buildSlipPdf(
        {
          id: e.proposal_id,
          number: 0,
          year: 0,
          client_name: e.client_name,
          subject: e.subject,
          issued: true,
          revision: e.revision,
          contract_number: e.contract_number,
        },
        {
          ...emptySlip,
          company: e.client_name,
          address: deliveryAddress(e.plan),
          day: e.plan.date,
          equipment: e.plan.equipment,
          notes: e.plan.time ? "Horário acordado: " + e.plan.time : "",
        },
        "entrega",
      );
      openPdfPreview({
        title: "Ficha de entrega",
        fileName: "Ficha de entrega.pdf",
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  function move(index: number, delta: number) {
    const next = [...rows];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    setOrder(next);
  }
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">Itinerário de entregas</h2>
          <p className="text-sm text-muted-foreground">
            Organize a sequência das entregas validadas para o dia.
          </p>
        </div>
        <label className="grid gap-1 text-sm">
          Dia
          <Input
            type="date"
            value={day}
            disabled={busy}
            onChange={(e) => {
              setDay(e.target.value);
              setOrder(null);
            }}
          />
        </label>
      </header>
      {q.isError && (
        <p role="alert">
          Não foi possível carregar o itinerário.{" "}
          <Button onClick={() => q.refetch()} variant="outline">
            Tentar novamente
          </Button>
        </p>
      )}
      {q.isPending ? (
        <p>Carregando…</p>
      ) : !rows.length && !q.isError ? (
        <p className="rounded-xl border p-4">Nenhuma entrega pendente programada para este dia.</p>
      ) : null}
      <ol className="divide-y rounded-xl border bg-card">
        {rows.map((e, i) => (
          <li key={e.proposal_id} className="flex gap-3 p-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <strong className="block">{e.client_name}</strong>
              <p className="text-xs text-muted-foreground">
                Contrato {e.contract_number} · {e.plan.time || "Sem horário combinado"}
              </p>
              <p className="text-sm">{deliveryAddress(e.plan)}</p>
              <p className="text-sm text-muted-foreground">{e.plan.equipment}</p>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(e)}
                  disabled={!!order}
                >
                  Conferir / editar
                </Button>
                <Button size="sm" variant="outline" onClick={() => void pdf(e)}>
                  <FileText />
                  Ficha PDF
                </Button>
                <a
                  className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" +
                    encodeURIComponent(deliveryAddress(e.plan))
                  }
                >
                  <MapPin className="size-4" />
                  Traçar rota
                </a>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={"Subir " + e.client_name}
                disabled={busy || i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={"Descer " + e.client_name}
                disabled={busy || i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown className="size-4" />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      {order && (
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void save()}>
            Salvar ordem do itinerário
          </Button>
          <Button disabled={busy} variant="ghost" onClick={() => setOrder(null)}>
            Cancelar alteração
          </Button>
        </div>
      )}
      {!!rows.length && (
        <Button variant="outline" onClick={onDelivery}>
          Abrir fichas para registrar entrega
        </Button>
      )}
      {editing && (
        <ValidationDialog
          id={editing.proposal_id}
          entry={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {pdfPreviewDialog}
    </section>
  );
}
