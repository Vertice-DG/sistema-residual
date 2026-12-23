import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowRight } from "lucide-react";
import logo from "@/assets/residual-logo-transparent.png";
import { commercialRpc } from "@/lib/commercial-clients";
import { useAuth } from "@/hooks/use-auth";
import { buildSlipPdf, emptySlip, type Order, type Slip } from "@/lib/operational-slip";
import { money, proposalCode, shortDate, todayIso } from "@/lib/proposals";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/proposals/ProposalFields";
import { CommercialAddress } from "@/components/CommercialAddress";
import { DeliveryPhotos } from "./DeliveryPhotos";
import { SignatureField } from "./SignatureField";
export type EquipmentOrder = Order & {
  service_address: string | null;
  site: string | null;
  equipment: string | null;
  residue: string | null;
  registered_address?: string | null;
  client_contact?: string | null;
  client_phone?: string | null;
  delivered?: boolean;
  delivery_day?: string | null;
  delivered_address?: string | null;
  delivered_equipment?: string | null;
  exchange_price: number | null;
};
export type Kind = "entrega" | "troca" | "retirada";
type Fields = Pick<
  Slip,
  | "company"
  | "address"
  | "equipment"
  | "day"
  | "residue"
  | "notes"
  | "driver"
  | "clientSigner"
  | "clientSignature"
  | "driverSignature"
> & { replacement: string };
export type Event = { id: string; kind: Kind; seq: number; fields: Fields; amount: number | null };
export function OperationalOrder({
  order,
  deliveryOnly = false,
}: {
  order: EquipmentOrder;
  deliveryOnly?: boolean;
}) {
  const { user } = useAuth(),
    qc = useQueryClient(),
    { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const [chosenAction, setAction] = useState<Kind | null>(null);
  const history = useQuery({
    queryKey: ["equipment-events", user?.id, order.id],
    queryFn: () => commercialRpc<Event[]>("equipment_history", { target: order.id }),
    staleTime: 0,
  });
  const last = history.data?.at(-1);
  const action = deliveryOnly ? (last ? null : "entrega") : chosenAction;
  async function pdf(fields: Partial<Slip>, e?: Event) {
    try {
      const title = e ? "Ficha de " + e.kind : "Romaneio anterior";
      const blob = await buildSlipPdf(
        order,
        { ...emptySlip, ...fields },
        e?.kind,
        e?.fields.replacement,
        e?.amount == null ? undefined : money(e.amount),
      );
      openPdfPreview({
        title,
        subtitle: proposalCode(order),
        fileName: title + " - " + proposalCode(order).replace("/", "-") + ".pdf",
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch {
      toast.error("Não foi possível abrir o PDF.");
    }
  }
  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3">
        <img src={logo} className="h-14 rounded bg-white p-1" alt="Residual" />
        <div>
          <h1 className="text-xl font-bold">{order.client_name}</h1>
          {(order.client_contact || order.client_phone) && (
            <p className="text-sm text-muted-foreground">
              {[order.client_contact, order.client_phone].filter(Boolean).join(" · ")}
            </p>
          )}
          <p>
            {proposalCode(order)} · {order.subject}
          </p>
        </div>
      </header>

      {history.isPending ? (
        "Carregando fichas…"
      ) : history.isError ? (
        <p role="alert">{history.error.message}</p>
      ) : (
        <>
          {history.data
            .filter((e) => !deliveryOnly || e.kind === "entrega")
            .map((e) => (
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
                    {deliveryOnly && <> · {e.fields.address}</>}
                    {e.amount !== null && " · " + money(e.amount)}
                  </p>
                </div>
                <Button variant="outline" onClick={() => void pdf(e.fields, e)}>
                  Abrir PDF
                </Button>
              </div>
            ))}
          {action ? (
            <EventForm
              key={action}
              order={order}
              kind={action}
              last={last}
              cancel={deliveryOnly ? undefined : () => setAction(null)}
              done={async () => {
                await Promise.all([
                  qc.invalidateQueries({ queryKey: ["equipment-events"] }),
                  qc.invalidateQueries({ queryKey: ["approved-billing"] }),
                  qc.invalidateQueries({ queryKey: ["operational-queue"] }),
                ]);
                setAction(null);
              }}
            />
          ) : deliveryOnly ? null : !last ? (
            <Button onClick={() => setAction("entrega")}>Preencher ficha de entrega</Button>
          ) : last.kind !== "retirada" ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setAction("retirada")}>Preencher ficha de retirada</Button>
              <Button variant="outline" onClick={() => setAction("troca")}>
                Registrar troca solicitada
              </Button>
            </div>
          ) : (
            <p className="text-sm">Retirada concluída · disponível no Financeiro</p>
          )}
        </>
      )}
      <DeliveryPhotos proposalId={order.id} />
      {order.revision > 0 && (
        <Button
          variant="ghost"
          onClick={async () => {
            try {
              const legacy = await commercialRpc<{ fields: Partial<Slip> }>(
                "read_operational_slip",
                { target: order.id },
              );
              await pdf(legacy.fields);
            } catch {
              toast.error("Falha ao abrir o romaneio anterior.");
            }
          }}
        >
          Consultar romaneio anterior
        </Button>
      )}
      {pdfPreviewDialog}
    </div>
  );
}
const fieldClass = "h-11 md:h-10";

function FormBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

export type EventSubmission = {
  requestId: string;
  previous: number;
  kind: Kind;
  fields: Fields;
  amount: number | null;
};
export function EventForm({
  order,
  kind,
  last,
  cancel,
  done,
  submitEvent,
  addresses,
  extra,
  equipmentOptions,
}: {
  order: EquipmentOrder;
  kind: Kind;
  last?: Event;
  cancel?: () => void;
  done: () => Promise<void>;
  /** Operações avulsas gravam por outra função e não têm valor obrigatório na troca. */
  submitEvent?: (event: EventSubmission) => Promise<void>;
  addresses?: string[];
  extra?: ReactNode;
  /** Sugestões de equipamentos para a troca (os já usados nas operações). */
  equipmentOptions?: string[];
}) {
  const standalone = !!submitEvent;
  const { user } = useAuth();
  const [previous] = useState(last?.seq ?? 0);
  const [requestId] = useState(() => crypto.randomUUID());
  const [fields, setFields] = useState<Fields>({
    company: order.client_name,
    address:
      last?.fields.address ||
      order.service_address ||
      (order.site?.trim().toLowerCase() !== "sua área operacional" ? order.site : "") ||
      order.registered_address ||
      "",
    equipment: last?.fields.replacement || last?.fields.equipment || order.equipment || "",
    replacement: "",
    day: todayIso(),
    residue: order.residue || "",
    notes: "",
    driver: "",
    clientSigner: "",
    clientSignature: "",
    driverSignature: "",
  });
  const [amount, setAmount] = useState<number | null>(order.exchange_price ?? null),
    [busy, setBusy] = useState(false);
  const locations = useQuery({
    enabled: !standalone,
    queryKey: ["operational-addresses", user?.id, order.id],
    queryFn: () =>
      commercialRpc<{ customer: string; address: string | null }[]>("operational_addresses", {
        proposal: order.id,
      }),
  });
  const change = (k: keyof Fields, v: string) => setFields((f) => ({ ...f, [k]: v }));
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      if (submitEvent)
        await submitEvent({
          requestId,
          previous,
          kind,
          fields,
          amount: kind === "troca" ? amount : null,
        });
      else
        await commercialRpc("complete_equipment_event", {
          target: order.id,
          request_id: requestId,
          previous,
          action: kind,
          details: fields,
          agreed: kind === "troca" ? amount : null,
        });
      await done();
      toast.success("Ficha de " + kind + " registrada.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao registrar ficha.");
    } finally {
      setBusy(false);
    }
  }
  const verb = kind === "entrega" ? "Entregando" : kind === "retirada" ? "Retirando" : "";
  const options = [...new Set([fields.equipment, ...(equipmentOptions ?? [])].filter(Boolean))];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={busy} className="space-y-4">
        <legend className="sr-only">Ficha de {kind}</legend>
        <FormBlock title="Quando e onde">
          <Field label={"Data da " + kind}>
            <Input
              required
              type="date"
              className={fieldClass}
              min={last?.fields.day}
              max={todayIso()}
              value={fields.day}
              onChange={(e) => change("day", e.target.value)}
            />
          </Field>
          <div className="grid gap-1.5 text-sm font-medium">
            <span>Endereço de atendimento</span>
            <CommercialAddress
              customer={standalone ? null : locations.data?.[0]?.customer}
              proposal={standalone ? undefined : order.id}
              value={fields.address}
              addresses={
                addresses ?? (locations.data ?? []).flatMap((a) => (a.address ? [a.address] : []))
              }
              onChange={(a) => change("address", a)}
            />
            <Input
              required
              maxLength={1000}
              className={fieldClass}
              placeholder="Rua, número, bairro e cidade"
              value={fields.address}
              onChange={(e) => change("address", e.target.value)}
            />
          </div>
        </FormBlock>
        <FormBlock title="Equipamento">
          {kind === "troca" ? (
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
              <Field label="Retirando">
                <Input
                  required
                  maxLength={1000}
                  list="ficha-equipamentos"
                  className={fieldClass}
                  placeholder="Caçamba que estava no cliente"
                  value={fields.equipment}
                  onChange={(e) => change("equipment", e.target.value)}
                />
              </Field>
              <ArrowRight
                aria-hidden
                className="mx-auto hidden size-5 text-primary sm:mb-3 sm:block"
              />
              <Field label="Deixando">
                <Input
                  required
                  maxLength={1000}
                  list="ficha-equipamentos"
                  className={fieldClass}
                  placeholder="Caçamba deixada no lugar"
                  value={fields.replacement}
                  onChange={(e) => change("replacement", e.target.value)}
                />
              </Field>
            </div>
          ) : (
            <Field label={verb + " qual equipamento"}>
              <Input
                required
                maxLength={1000}
                list="ficha-equipamentos"
                className={fieldClass}
                placeholder="Ex.: Caçamba 5 m³"
                value={fields.equipment}
                onChange={(e) => change("equipment", e.target.value)}
              />
            </Field>
          )}
          <datalist id="ficha-equipamentos">
            {options.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <Field label="Tipo de resíduo (opcional)">
            <Input
              maxLength={1000}
              className={fieldClass}
              placeholder="Ex.: Entulho, madeira, gesso"
              value={fields.residue}
              onChange={(e) => change("residue", e.target.value)}
            />
          </Field>
          {kind === "troca" && (
            <Field
              label={
                standalone
                  ? "Valor da troca (opcional, só informativo)"
                  : "Valor acordado desta troca"
              }
            >
              <MoneyInput
                value={amount}
                onChange={setAmount}
                placeholder={standalone ? "Opcional" : "Informe o valor"}
              />
            </Field>
          )}
        </FormBlock>
        {extra}
        <FormBlock title="Assinaturas">
          <div className="grid gap-5 sm:grid-cols-2">
            {(["clientSigner", "driver"] as const).map((k) => {
              const sig = k === "driver" ? "driverSignature" : "clientSignature",
                label = k === "driver" ? "Motorista" : "Responsável do cliente";
              return (
                <div className="space-y-2" key={k}>
                  <Field label={label}>
                    <Input
                      className={fieldClass}
                      placeholder="Nome"
                      autoComplete="off"
                      value={fields[k]}
                      onChange={(e) => change(k, e.target.value)}
                    />
                  </Field>
                  <SignatureField
                    label={"Assinatura · " + label}
                    value={fields[sig]}
                    onChange={(v) => change(sig, v)}
                  />
                </div>
              );
            })}
          </div>
        </FormBlock>
        <FormBlock title="Mais detalhes">
          <Field label="Empresa (como sai na ficha)">
            <Input
              required
              maxLength={1000}
              className={fieldClass}
              value={fields.company}
              onChange={(e) => change("company", e.target.value)}
            />
          </Field>
          <Field label="Observações (opcional)">
            <textarea
              maxLength={1000}
              rows={3}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm"
              value={fields.notes}
              onChange={(e) => change("notes", e.target.value)}
            />
          </Field>
        </FormBlock>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          {cancel && (
            <Button type="button" variant="outline" className="h-12 sm:h-10" onClick={cancel}>
              Voltar
            </Button>
          )}
          <Button
            className="h-12 text-base sm:h-10 sm:text-sm"
            disabled={!standalone && kind === "troca" && amount === null}
          >
            {busy ? "Salvando…" : "Concluir " + kind}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
