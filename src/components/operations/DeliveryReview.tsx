import { useState, type FormEvent } from "react";
import { FileText, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { DeliveryCamera } from "./DeliveryCamera";
import { SignatureField } from "./SignatureField";
import { captureDeliveryPhoto, deliveryMap } from "@/lib/delivery-proof";
import {
  deliveryAddress,
  readDelivery,
  saveDelivery,
  type DeliveryPlan,
  type DeliveryReview as RecordState,
} from "@/lib/delivery-review";
import type { RevenueSource } from "@/lib/contract-receipts";
import { proposalCode, shortDate, todayIso } from "@/lib/proposals";

const box = "space-y-4 rounded-xl border bg-card p-4 sm:p-6";
const stamp = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function PlanForm({
  source,
  busy,
  onSave,
  initial,
  validation = false,
}: {
  source: RevenueSource;
  busy: boolean;
  onSave: (plan: DeliveryPlan) => void;
  initial?: DeliveryPlan;
  validation?: boolean;
}) {
  const [confirmed, setConfirmed] = useState(false);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const val = (key: string) => String(f.get(key) || "").trim();
    onSave({
      cep: val("cep").replace(/^(\d{5})-?(\d{3})$/, "$1-$2"),
      street: val("street"),
      number: val("number"),
      district: val("district"),
      city: val("city"),
      uf: val("uf").toUpperCase(),
      complement: val("complement"),
      date: val("date"),
      time: val("time"),
      equipment: val("equipment"),
    });
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {(
        [
          ["cep", "CEP"],
          ["street", "Nome da rua ou avenida"],
          ["number", "Número ou s/n"],
          ["complement", "Complemento (opcional)"],
          ["district", "Bairro"],
          ["city", "Cidade"],
          ["uf", "UF"],
          ["date", "Data da entrega"],
          ["time", "Horário acordado (opcional)"],
          ["equipment", "Equipamento previsto"],
        ] as const
      ).map(([key, label]) => (
        <label key={key} className="grid gap-1 text-sm font-medium">
          {label}
          <Input
            name={key}
            required={key !== "time" && key !== "complement"}
            type={key === "date" ? "date" : key === "time" ? "time" : "text"}
            inputMode={key === "cep" ? "numeric" : undefined}
            maxLength={key === "uf" ? 2 : key === "cep" ? 9 : 250}
            pattern={
              key === "cep" ? "[0-9]{5}-?[0-9]{3}" : key === "uf" ? "[a-zA-Z]{2}" : undefined
            }
            defaultValue={
              initial?.[key] ??
              (key === "date"
                ? todayIso()
                : key === "equipment" && "equipment" in source.content
                  ? source.content.equipment
                  : undefined)
            }
          />
        </label>
      ))}
      {validation && (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Conferi o contrato e confirmei o endereço e os equipamentos da entrega.
        </label>
      )}
      <Button disabled={busy || (validation && !confirmed)} className="sm:col-span-2">
        {validation ? "Validar e incluir no itinerário" : "Encaminhar ao operacional"}
      </Button>
    </form>
  );
}

export function DeliveryReview({
  source,
  storageId = source.id,
  tab,
  operational,
  record,
  setDetails,
  update,
}: {
  source: RevenueSource;
  storageId?: string;
  tab: string;
  operational: () => void;
  record: RecordState;
  setDetails: (v: boolean) => void;
  update: (r: RecordState) => void;
}) {
  const [step, setStep] = useState(false);
  const [signature, setSignature] = useState(""),
    [name, setName] = useState(""),
    [manual, setManual] = useState("");
  const [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  async function commit(changes: Partial<RecordState>) {
    try {
      update(await saveDelivery(storageId, record, changes));
      return true;
    } catch (e) {
      setError((e as Error).message);
      update(await readDelivery(storageId));
      return false;
    }
  }
  async function action(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const alert = error && (
    <p role="alert" className="rounded border border-destructive/30 p-3 text-sm text-destructive">
      {error}
    </p>
  );
  const { plan, photo, received } = record;
  const heading = (
    <div>
      <p className="text-sm text-muted-foreground">
        {source.contract_number} · {proposalCode(source)}
      </p>
      <h2 className="text-lg font-semibold">{source.client_name}</h2>
    </div>
  );
  if (tab === "Contratos")
    return (
      <div className="max-w-3xl space-y-3">
        {plan ? (
          <Button size="sm" variant="outline" onClick={operational}>
            Ver entrega no operacional
          </Button>
        ) : (
          <Button size="sm" disabled={!!busy} onClick={() => setStep(true)}>
            Preparar ficha de entrega
          </Button>
        )}
        {alert}
        <Dialog
          open={!!step}
          onOpenChange={(v) => {
            if (!v && !busy) setStep(false);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>Preparar ficha de entrega</DialogTitle>
            <DialogDescription>
              {source.contract_number} · {source.client_name}
            </DialogDescription>
            <PlanForm
              source={source}
              busy={!!busy}
              onSave={(p) =>
                void action("Encaminhando…", async () => {
                  if (
                    Object.entries(p).some(
                      ([k, v]) => k !== "time" && k !== "complement" && !v.trim(),
                    )
                  )
                    throw new Error("Preencha os campos obrigatórios da entrega.");
                  if (await commit({ plan: p })) {
                    setStep(false);
                    setDetails(false);
                    operational();
                  }
                })
              }
            />
            {alert}
          </DialogContent>
        </Dialog>
      </div>
    );

  return (
    <div className="max-w-3xl space-y-4">
      {!plan ? (
        <p className={box}>Nenhuma entrega encaminhada.</p>
      ) : (
        <>
          <Button variant="outline" onClick={() => setDetails(false)} disabled={!!busy}>
            Voltar às entregas
          </Button>
          <section className={box}>
            {heading}
            <p>
              <strong>Endereço agendado</strong>
              <br />
              {deliveryAddress(plan)}
            </p>
            <p>
              {shortDate(plan.date)} · {plan.time || "Horário livre"} · {plan.equipment}
            </p>
            <Button
              variant="outline"
              onClick={() =>
                void action("Abrindo PDF…", async () => {
                  const { deliveryPdf } = await import("@/lib/delivery-review-pdf");
                  const blob = deliveryPdf(source, record);
                  openPdfPreview({
                    title: "Ficha de entrega",
                    subtitle: source.contract_number || source.client_name,
                    fileName:
                      "Ficha-de-entrega-" + source.contract_number?.replace(/\s+/g, "-") + ".pdf",
                    url: URL.createObjectURL(blob),
                    revokeOnClose: true,
                  });
                })
              }
              disabled={!!busy}
            >
              <FileText size={16} />
              Ver ficha em PDF
            </Button>
          </section>
          <section className={box}>
            <h3 className="text-lg font-semibold">Foto da entrega</h3>
            {!received && (
              <>
                <p className="text-sm text-muted-foreground">
                  Fotografe o equipamento no local. Permita o uso do GPS para registrar o ponto e
                  consultar o endereço no Google Maps.
                </p>
                <DeliveryCamera
                  disabled={!!busy}
                  hasPhoto={!!photo}
                  onCapture={(f) =>
                    void action("Registrando foto e localização…", async () => {
                      const p = await captureDeliveryPhoto(f);
                      if (await commit({ photo: p })) setManual("");
                    })
                  }
                />
              </>
            )}
            {photo && (
              <>
                <img
                  src={photo.image}
                  alt="Equipamento no momento da entrega"
                  className="max-h-64 max-w-full rounded-md object-contain"
                />
                <p className="text-sm">
                  {stamp(photo.capturedAt)} (Brasília)
                  <br />
                  {photo.lat.toFixed(6)}, {photo.lng.toFixed(6)} · precisão estimada de{" "}
                  {Math.round(photo.accuracy)} m
                </p>
                <a
                  className="inline-flex items-center gap-1 text-sm underline"
                  href={deliveryMap(photo.lat, photo.lng)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MapPin size={15} />
                  Abrir local no Google Maps
                </a>
                {photo.address ? (
                  <p>
                    <strong>Endereço do registro</strong>
                    <br />
                    {photo.address} ·{" "}
                    {photo.addressSource === "google" ? "Google Maps" : "informado no local"}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm">
                      GPS registrado. A consulta automática do endereço está indisponível.
                    </p>
                    <label className="grid gap-1 text-sm">
                      Endereço conferido no local
                      <Input
                        value={manual}
                        maxLength={350}
                        onChange={(e) => setManual(e.target.value)}
                      />
                    </label>
                    <Button
                      variant="outline"
                      disabled={!!busy || !manual.trim()}
                      onClick={() =>
                        void action("Salvando endereço…", async () => {
                          await commit({
                            photo: { ...photo, address: manual.trim(), addressSource: "manual" },
                          });
                        })
                      }
                    >
                      Salvar endereço conferido
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
          <section className={box}>
            <h3 className="text-lg font-semibold">Recebimento</h3>
            {received ? (
              <>
                <p>
                  {received.name} · {stamp(received.at)} (Brasília)
                </p>
                <img
                  src={received.signature}
                  alt="Assinatura de recebimento"
                  className="max-w-xs w-full"
                />
              </>
            ) : (
              <>
                <label className="grid gap-1 text-sm">
                  Nome de quem recebeu
                  <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <SignatureField
                  label="Assinatura de quem recebeu"
                  value={signature}
                  onChange={setSignature}
                />
                <Button
                  disabled={!!busy || !signature || !name.trim() || (!!photo && !photo.address)}
                  onClick={() =>
                    void action("Confirmando recebimento…", async () => {
                      await commit({
                        received: { name: name.trim(), signature, at: new Date().toISOString() },
                      });
                    })
                  }
                >
                  Confirmar recebimento
                </Button>
              </>
            )}
          </section>
        </>
      )}
      {busy && <p role="status">{busy}</p>}
      {alert}
      {pdfPreviewDialog}
    </div>
  );
}
