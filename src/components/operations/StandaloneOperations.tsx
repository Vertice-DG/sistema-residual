/**
 * Operações do Operacional, independentes de proposta e contrato: cada uma é
 * de um cliente, pode ser programada no itinerário e segue entrega → trocas →
 * retirada, com fichas, assinaturas, fotos e PDF. Só registro operacional
 * (não gera cobrança). O vínculo com um contrato do cliente é opcional.
 * Banco: supabase/migrations/20261223150000_standalone_operations.sql e
 * 20261223160000_operations_independent.sql
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarClock,
  FileText,
  MapPin,
  Pencil,
  Plus,
} from "lucide-react";
import { commercialRpc } from "@/lib/commercial-clients";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { matchesCustomerMode } from "@/lib/test-customers";
import { buildSlipPdf, emptySlip } from "@/lib/operational-slip";
import { money, shortDate, todayIso } from "@/lib/proposals";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EventForm, type EquipmentOrder, type Event, type Kind } from "./OperationalOrder";
import {
  DeliveryPhotos,
  DraftDeliveryPhotos,
  saveOperationPhotos,
  type CapturedPhoto,
} from "./DeliveryPhotos";

type Client = { id: string; name: string; legal_name: string | null; addresses: string[] };
export type Plan = {
  date: string;
  time: string;
  address: string;
  equipment: string;
  residue: string;
  notes: string;
};
export type Status = "programada" | Kind;
export type OperationSummary = {
  id: string;
  number: number;
  client_id: string;
  client_name: string;
  legal_name: string | null;
  created_at: string;
  status: Status;
  last_day: string;
  delivered_on: string | null;
  equipment: string | null;
  address: string | null;
  plan: Plan | null;
  route_position: number;
  revision: number;
  contract_id: string | null;
  contract_number: string | null;
};

export const operationCode = (number: number) => `Operação nº ${number}`;
export const statusLabel: Record<Status, string> = {
  programada: "Programada",
  entrega: "Entregue",
  troca: "Trocada",
  retirada: "Retirada",
};
const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-base md:text-sm";
const emptyPlan = (): Plan => ({
  date: todayIso(),
  time: "",
  address: "",
  equipment: "",
  residue: "",
  notes: "",
});

// Ficha e PDF usam o mesmo formato de sempre, identificados pela operação.
const orderFor = (clientName: string, number?: number, plan?: Plan | null): EquipmentOrder => ({
  id: "",
  year: 0,
  number: 0,
  client_name: clientName,
  subject: "Operação",
  revision: 0,
  issued: false,
  service_address: plan?.address || null,
  site: null,
  equipment: plan?.equipment || null,
  residue: plan?.residue || null,
  exchange_price: null,
  slip_code: number ? operationCode(number) : "Operação",
});

export function useOperationClients() {
  const { user } = useAuth();
  const mode = useDataSource()?.mode ?? "real";
  const query = useQuery({
    queryKey: ["standalone-clients", user?.id],
    queryFn: () => commercialRpc<Client[]>("standalone_operation_clients", {}),
  });
  const clients = useMemo(
    () => (query.data ?? []).filter((c) => matchesCustomerMode(c.legal_name || c.name, mode)),
    [query.data, mode],
  );
  return { ...query, clients };
}

export function useOperations() {
  const { user } = useAuth();
  const mode = useDataSource()?.mode ?? "real";
  const query = useQuery({
    queryKey: ["standalone-operations", user?.id],
    queryFn: () => commercialRpc<OperationSummary[]>("standalone_operations_list", {}),
    refetchInterval: 15000,
  });
  const operations = useMemo(
    () =>
      (query.data ?? []).filter((o) => matchesCustomerMode(o.legal_name || o.client_name, mode)),
    [query.data, mode],
  );
  return { ...query, operations };
}

const refreshAll = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: ["standalone-operations"] }),
    qc.invalidateQueries({ queryKey: ["standalone-history"] }),
  ]);

const planPdf = async (o: OperationSummary) =>
  buildSlipPdf(
    orderFor(o.client_name, o.number, o.plan),
    {
      ...emptySlip,
      company: o.client_name,
      address: o.plan?.address ?? "",
      day: o.plan?.date ?? "",
      equipment: o.plan?.equipment ?? "",
      residue: o.plan?.residue ?? "",
      notes: [o.plan?.time ? "Horário combinado: " + o.plan.time : "", o.plan?.notes ?? ""]
        .filter(Boolean)
        .join(" · "),
    },
    "entrega",
  );

const routeLink = (address: string) =>
  "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" +
  encodeURIComponent(address);

/** Campos da programação de uma entrega. */
function PlanFields({
  plan,
  onChange,
  addresses,
}: {
  plan: Plan;
  onChange: (p: Plan) => void;
  addresses: string[];
}) {
  const set = (patch: Partial<Plan>) => onChange({ ...plan, ...patch });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="plan-date">Data da entrega</Label>
        <Input
          id="plan-date"
          type="date"
          required
          value={plan.date}
          onChange={(e) => set({ date: e.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="plan-time">Horário (opcional)</Label>
        <Input
          id="plan-time"
          type="time"
          value={plan.time}
          onChange={(e) => set({ time: e.target.value })}
        />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="plan-address">Endereço de atendimento</Label>
        {addresses.length > 0 && (
          <select
            aria-label="Endereços cadastrados"
            className={selectClass}
            value={addresses.includes(plan.address) ? plan.address : ""}
            onChange={(e) => set({ address: e.target.value })}
          >
            <option value="">Selecionar endereço cadastrado</option>
            {addresses.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        )}
        <Input
          id="plan-address"
          required
          maxLength={1000}
          value={plan.address}
          onChange={(e) => set({ address: e.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="plan-equipment">Equipamento</Label>
        <Input
          id="plan-equipment"
          required
          maxLength={1000}
          placeholder="Ex.: Caçamba 5 m³"
          value={plan.equipment}
          onChange={(e) => set({ equipment: e.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="plan-residue">Tipo de resíduo (opcional)</Label>
        <Input
          id="plan-residue"
          maxLength={1000}
          value={plan.residue}
          onChange={(e) => set({ residue: e.target.value })}
        />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="plan-notes">Observações (opcional)</Label>
        <Input
          id="plan-notes"
          maxLength={1000}
          value={plan.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </div>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
      {n}
    </span>
  );
}

export type NewMode = "agora" | "programar" | "troca" | "retirada";
const MODE_INFO: Record<NewMode, [title: string, hint: string, step: string]> = {
  agora: [
    "Registrar a entrega agora",
    "Ficha com foto e assinaturas, no local.",
    "Ficha de entrega",
  ],
  programar: ["Programar no itinerário", "Data, horário e endereço para a rota.", "Programação"],
  troca: ["Troca", "Retira a caçamba cheia e deixa outra.", "Ficha de troca"],
  retirada: ["Retirada", "Retira a caçamba e encerra.", "Ficha de retirada"],
};

/**
 * Nova operação: registrar a entrega agora ou programá-la no itinerário.
 * Em Trocas e retiradas, começa direto por uma troca ou retirada, para a
 * caçamba que já estava no cliente antes de existir a ficha de entrega.
 */
export function NewOperation({
  onCreated,
  onCancel,
  initialMode = "agora",
  modes = ["agora", "programar"],
}: {
  onCreated: (id: string) => void;
  onCancel: () => void;
  initialMode?: NewMode;
  modes?: NewMode[];
}) {
  const qc = useQueryClient();
  const { clients, isPending, isError, error } = useOperationClients();
  const [clientId, setClientId] = useState("");
  const [mode, setMode] = useState<NewMode>(initialMode);
  const { operations } = useOperations();
  const equipmentOptions = [
    ...new Set(
      operations
        .flatMap((o) => [o.equipment, o.plan?.equipment])
        .filter((name): name is string => !!name?.trim()),
    ),
  ];
  const movement = mode === "troca" || mode === "retirada";
  const [plan, setPlan] = useState<Plan>(emptyPlan);
  const [busy, setBusy] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const client = clients.find((c) => c.id === clientId);
  // A ficha chama submitEvent e logo depois done, antes de um novo render.
  const created = useRef<string | null>(null);
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [needClient, setNeedClient] = useState(false);
  const clientRef = useRef<HTMLSelectElement>(null);
  function choose(value: NewMode) {
    setMode(value);
    if (!client) {
      setNeedClient(true);
      clientRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      clientRef.current?.focus();
    }
  }
  async function schedule() {
    if (!client || busy) return;
    setBusy(true);
    try {
      await commercialRpc("schedule_operation", { target: requestId, customer: client.id, plan });
      await refreshAll(qc);
      toast.success("Entrega programada no itinerário.");
      onCreated(requestId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível programar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 pt-2">
      <Button variant="ghost" onClick={onCancel}>
        <ArrowLeft />
        Voltar
      </Button>
      <div>
        <h2 className="text-lg font-semibold">
          {modes.includes("agora") ? "Nova operação" : "Registrar troca ou retirada"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {modes.includes("agora")
            ? "Entrega de equipamento para um cliente. Depois dela, a troca e a retirada ficam em Trocas e retiradas."
            : "Para a caçamba que já estava no cliente, sem ficha de entrega no sistema."}
        </p>
      </div>
      <div className="space-y-2">
        <label htmlFor="operation-client" className="flex items-center gap-2 text-sm font-semibold">
          <Step n={1} />
          Cliente
        </label>
        <select
          id="operation-client"
          ref={clientRef}
          aria-invalid={needClient && !client}
          aria-describedby={needClient && !client ? "operation-client-hint" : undefined}
          className={`${selectClass} h-12 md:h-11 ${needClient && !client ? "border-destructive ring-2 ring-destructive/30" : ""}`}
          value={clientId}
          disabled={isPending}
          onChange={(e) => {
            setClientId(e.target.value);
            setPhotos([]);
          }}
        >
          <option value="">
            {isPending ? "Carregando clientes…" : "Toque para escolher o cliente"}
          </option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {needClient && !client && (
          <p
            id="operation-client-hint"
            role="alert"
            className="text-sm font-medium text-destructive"
          >
            Escolha o cliente primeiro para abrir a ficha.
          </p>
        )}
        {isError && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Step n={2} />
          {modes.includes("agora") ? "Como registrar" : "O que vai fazer"}
        </p>
        <div role="radiogroup" aria-label="Como registrar" className="grid gap-2 sm:grid-cols-2">
          {modes
            .map((value) => [value, ...MODE_INFO[value]] as const)
            .map(([value, title, hint]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => choose(value)}
                className={`min-h-14 rounded-lg border p-3 text-left text-sm transition-colors ${mode === value ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/40"}`}
              >
                <span className="block font-medium">{title}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </button>
            ))}
        </div>
      </div>
      {!client && (
        <button
          type="button"
          onClick={() => choose(mode)}
          className="w-full rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground"
        >
          A ficha aparece aqui depois que você escolher o cliente.
        </button>
      )}
      {client && (
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Step n={3} />
          {MODE_INFO[mode][2]} ·{client.name}
        </p>
      )}
      {client && mode === "programar" && (
        <form
          className="space-y-4 rounded-xl border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void schedule();
          }}
        >
          <fieldset disabled={busy} className="space-y-4">
            <PlanFields plan={plan} onChange={setPlan} addresses={client.addresses} />
            <div className="flex flex-wrap gap-2">
              <Button>
                <CalendarClock className="size-4" />
                Programar entrega
              </Button>
              <Button type="button" variant="outline" onClick={onCancel}>
                Voltar
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {client && mode === "agora" && (
        <EventForm
          key={client.id}
          order={orderFor(client.name)}
          kind="entrega"
          addresses={client.addresses}
          cancel={onCancel}
          extra={<DraftDeliveryPhotos photos={photos} onChange={setPhotos} />}
          submitEvent={async ({ requestId: eventId, fields }) => {
            created.current = await commercialRpc<string>("create_standalone_operation", {
              customer: client.id,
              request_id: eventId,
              details: fields,
            });
            await saveOperationPhotos(created.current, photos);
          }}
          done={async () => {
            await refreshAll(qc);
            if (created.current) onCreated(created.current);
          }}
        />
      )}
      {client && movement && (
        <EventForm
          key={client.id + mode}
          order={orderFor(client.name)}
          kind={mode === "troca" ? "troca" : "retirada"}
          addresses={client.addresses}
          cancel={onCancel}
          equipmentOptions={equipmentOptions}
          submitEvent={async ({ requestId: eventId, kind, fields, amount }) => {
            created.current = await commercialRpc<string>("start_standalone_operation", {
              customer: client.id,
              request_id: eventId,
              action: kind,
              details: fields,
              agreed: amount,
            });
          }}
          done={async () => {
            await refreshAll(qc);
            if (created.current) onCreated(created.current);
          }}
        />
      )}
    </section>
  );
}

function EditPlanDialog({
  operation,
  onClose,
}: {
  operation: OperationSummary;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { clients } = useOperationClients();
  const [plan, setPlan] = useState<Plan>({ ...emptyPlan(), ...operation.plan });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await commercialRpc("update_operation_plan", {
        target: operation.id,
        expected_revision: operation.revision,
        plan,
      });
      await refreshAll(qc);
      toast.success("Programação atualizada.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar programação</DialogTitle>
          <DialogDescription>
            {operation.client_name} · {operationCode(operation.number)}
          </DialogDescription>
        </DialogHeader>
        <form
          id="edit-plan"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy}>
            <PlanFields
              plan={plan}
              onChange={setPlan}
              addresses={clients.find((c) => c.id === operation.client_id)?.addresses ?? []}
            />
          </fieldset>
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-plan" disabled={busy}>
            {busy ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Vínculo opcional com um contrato do cliente, só como referência. */
function ContractLink({ operation }: { operation: OperationSummary }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const contracts = useQuery({
    queryKey: ["operation-contracts", user?.id, operation.client_id],
    queryFn: () =>
      commercialRpc<{ proposal_id: string; number: string }[]>("operation_client_contracts", {
        customer: operation.client_id,
      }),
  });
  const [busy, setBusy] = useState(false);
  if (!contracts.data?.length && !operation.contract_id) return null;
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">Contrato vinculado (opcional)</span>
      <select
        className={selectClass}
        disabled={busy}
        value={operation.contract_id ?? ""}
        onChange={async (e) => {
          setBusy(true);
          try {
            await commercialRpc("link_operation_contract", {
              target: operation.id,
              contract: e.target.value || null,
            });
            await refreshAll(qc);
            toast.success(e.target.value ? "Contrato vinculado." : "Vínculo removido.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Não foi possível vincular.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <option value="">Sem contrato</option>
        {(contracts.data ?? []).map((c) => (
          <option key={c.proposal_id} value={c.proposal_id}>
            Contrato {c.number}
          </option>
        ))}
      </select>
    </label>
  );
}

export function OperationDetail({ id, onBack }: { id: string; onBack?: () => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const { operations, isPending: listPending } = useOperations();
  const { clients } = useOperationClients();
  const summary = operations.find((o) => o.id === id);
  const [action, setAction] = useState<Kind | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);
  const history = useQuery({
    queryKey: ["standalone-history", user?.id, id],
    queryFn: () => commercialRpc<Event[]>("standalone_history", { target: id }),
    staleTime: 0,
  });
  if (!summary)
    return (
      <p className="pt-2 text-sm text-muted-foreground">
        {listPending ? "Carregando operação…" : "Operação não encontrada."}
      </p>
    );
  const order = orderFor(summary.client_name, summary.number, summary.plan);
  const last = history.data?.at(-1);
  const addresses = clients.find((c) => c.id === summary.client_id)?.addresses ?? [];
  const scheduled = summary.status === "programada";
  // Caçambas já usadas nas operações e nesta, para sugerir na troca.
  const equipmentOptions = [
    ...new Set(
      [
        ...operations.flatMap((o) => [o.equipment, o.plan?.equipment]),
        ...(history.data ?? []).flatMap((e) => [e.fields.equipment, e.fields.replacement]),
      ].filter((name): name is string => !!name?.trim()),
    ),
  ];
  async function openPdf(make: () => Promise<Blob>, title: string) {
    try {
      const blob = await make();
      openPdfPreview({
        title,
        subtitle: `${summary!.client_name} · ${operationCode(summary!.number)}`,
        fileName: `${title} - Operacao ${summary!.number}.pdf`,
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch {
      toast.error("Não foi possível abrir o PDF.");
    }
  }
  const nextAction: Kind | null = scheduled || (history.isSuccess && !last) ? "entrega" : action;
  return (
    <div className="space-y-4 pt-2">
      {onBack && (
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft />
          Voltar
        </Button>
      )}
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">{summary.client_name}</h2>
          <p className="text-sm text-muted-foreground">
            {operationCode(summary.number)}
            {summary.contract_number ? ` · Contrato ${summary.contract_number}` : ""}
          </p>
        </div>
        <Badge variant={scheduled ? "outline" : "secondary"}>{statusLabel[summary.status]}</Badge>
      </header>
      <ContractLink operation={summary} />
      {scheduled && summary.plan && (
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <p className="font-medium">
            Entrega programada para {shortDate(summary.plan.date)}
            {summary.plan.time ? ` às ${summary.plan.time}` : ""}
          </p>
          <p className="text-muted-foreground">
            {summary.plan.address} · {summary.plan.equipment}
            {summary.plan.notes ? ` · ${summary.plan.notes}` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditingPlan(true)}>
              <Pencil className="size-4" />
              Editar programação
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void openPdf(() => planPdf(summary), "Ficha de entrega")}
            >
              <FileText className="size-4" />
              Ficha PDF
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={routeLink(summary.plan.address)} target="_blank" rel="noreferrer">
                <MapPin className="size-4" />
                Traçar rota
              </a>
            </Button>
          </div>
        </div>
      )}
      {/* Foto com localização: disponível desde a entrega programada até a retirada. */}
      <DeliveryPhotos operationId={id} />
      {history.isPending ? (
        "Carregando fichas…"
      ) : history.isError ? (
        <p role="alert">{history.error.message}</p>
      ) : (
        <>
          {history.data.map((e) => (
            <div
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3"
            >
              <div>
                <strong>Ficha de {e.kind}</strong>
                <p className="text-sm">
                  {shortDate(e.fields.day)} ·{" "}
                  {e.kind === "troca" && e.fields.replacement
                    ? `Retirou ${e.fields.equipment} · Deixou ${e.fields.replacement}`
                    : e.fields.equipment}
                  {" · "}
                  {e.fields.address}
                  {e.amount !== null && " · " + money(e.amount)}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() =>
                  void openPdf(
                    () =>
                      buildSlipPdf(
                        order,
                        { ...emptySlip, ...e.fields },
                        e.kind,
                        e.fields.replacement,
                        e.amount == null ? undefined : money(e.amount),
                      ),
                    "Ficha de " + e.kind,
                  )
                }
              >
                Abrir PDF
              </Button>
            </div>
          ))}
          {nextAction ? (
            <EventForm
              key={nextAction + (last?.seq ?? 0)}
              order={order}
              kind={nextAction}
              last={last}
              addresses={addresses}
              equipmentOptions={equipmentOptions}
              cancel={scheduled ? undefined : () => setAction(null)}
              submitEvent={({ requestId, previous, kind, fields, amount }) =>
                commercialRpc("complete_standalone_event", {
                  target: id,
                  request_id: requestId,
                  previous,
                  action: kind,
                  details: fields,
                  agreed: amount,
                })
              }
              done={async () => {
                await refreshAll(qc);
                setAction(null);
              }}
            />
          ) : last && last.kind !== "retirada" ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setAction("retirada")}>Preencher ficha de retirada</Button>
              <Button variant="outline" onClick={() => setAction("troca")}>
                Registrar troca
              </Button>
            </div>
          ) : last ? (
            <p className="text-sm">Retirada concluída · operação encerrada</p>
          ) : null}
        </>
      )}
      {editingPlan && <EditPlanDialog operation={summary} onClose={() => setEditingPlan(false)} />}
      {pdfPreviewDialog}
    </div>
  );
}

/** Itinerário do dia: entregas programadas ainda não realizadas, na ordem da rota. */
export function OperationsItinerary({
  onOpen,
  onSchedule,
}: {
  onOpen: (id: string) => void;
  onSchedule: () => void;
}) {
  const qc = useQueryClient();
  const { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const { operations, isPending, isError, refetch } = useOperations();
  const [day, setDay] = useState(todayIso);
  const [order, setOrder] = useState<OperationSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<OperationSummary | null>(null);
  const planned = useMemo(
    () =>
      operations
        .filter((o) => o.status === "programada" && o.plan?.date === day)
        .sort(
          (a, b) =>
            (a.route_position || 9999) - (b.route_position || 9999) ||
            (a.plan?.time || "99").localeCompare(b.plan?.time || "99") ||
            a.number - b.number,
        ),
    [operations, day],
  );
  const rows = order ?? planned;
  function move(index: number, delta: number) {
    const next = [...rows];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    setOrder(next);
  }
  async function save() {
    setBusy(true);
    try {
      await commercialRpc("reorder_operations_itinerary", {
        day,
        ordered_ids: rows.map((r) => r.id),
        expected_versions: Object.fromEntries(rows.map((r) => [r.id, r.revision])),
      });
      setOrder(null);
      await refreshAll(qc);
      toast.success("Ordem do itinerário salva.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pdf(o: OperationSummary) {
    try {
      const blob = await planPdf(o);
      openPdfPreview({
        title: "Ficha de entrega",
        subtitle: `${o.client_name} · ${operationCode(o.number)}`,
        fileName: `Ficha de entrega - Operacao ${o.number}.pdf`,
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <section className="space-y-4 pt-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">Itinerário de entregas</h2>
          <p className="text-sm text-muted-foreground">
            Organize a sequência das entregas programadas para o dia.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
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
          <Button variant="outline" onClick={onSchedule}>
            <Plus className="size-4" />
            Programar entrega
          </Button>
        </div>
      </header>
      {isError && (
        <p role="alert">
          Não foi possível carregar o itinerário.{" "}
          <Button onClick={() => refetch()} variant="outline">
            Tentar novamente
          </Button>
        </p>
      )}
      {isPending ? (
        <p>Carregando…</p>
      ) : !rows.length && !isError ? (
        <p className="rounded-xl border p-4">Nenhuma entrega programada para este dia.</p>
      ) : (
        <ol className="divide-y rounded-xl border bg-card">
          {rows.map((o, i) => (
            <li key={o.id} className="flex gap-3 p-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <strong className="block">{o.client_name}</strong>
                <p className="text-xs text-muted-foreground">
                  {operationCode(o.number)} · {o.plan?.time || "Sem horário combinado"}
                </p>
                <p className="text-sm">{o.plan?.address}</p>
                <p className="text-sm text-muted-foreground">{o.plan?.equipment}</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="sm" onClick={() => onOpen(o.id)} disabled={!!order}>
                    Registrar entrega
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(o)}
                    disabled={!!order}
                  >
                    Editar
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void pdf(o)}>
                    <FileText />
                    Ficha PDF
                  </Button>
                  <a
                    className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs"
                    target="_blank"
                    rel="noreferrer"
                    href={routeLink(o.plan?.address ?? "")}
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
                  aria-label={"Subir " + o.client_name}
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={"Descer " + o.client_name}
                  disabled={busy || i === rows.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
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
      {editing && <EditPlanDialog operation={editing} onClose={() => setEditing(null)} />}
      {pdfPreviewDialog}
    </section>
  );
}
