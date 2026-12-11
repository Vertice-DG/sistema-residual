import { parseMoney, moneyInput } from "@/lib/proposals";
import { readExternalContract, type ContractSuggestions } from "@/lib/contract-reading";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FilePlus2, Upload, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { useAuth } from "@/hooks/use-auth";
import { useCommercialClients, commercialRpc } from "@/lib/commercial-clients";
import {
  independentDraft,
  prepareContractFile,
  type IndependentDetails,
} from "@/lib/independent-contract";
import { contractPdf } from "@/lib/residual-contract";
import { PriceGroupsEditor } from "@/components/proposals/ProposalFields";
import { supabase } from "@/integrations/supabase/client";
const initial = (): IndependentDetails => ({
  subject: "",
  service_address: "",
  equipment: "",
  scope: "",
  payment_terms: "",
  due_days: 15,
  term_months: 12,
  groups: [],
});
export function NewIndependentContract({ onCreated }: { onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false),
    [kind, setKind] = useState<"generated" | "attached">("generated"),
    [customerId, setCustomerId] = useState(""),
    [number, setNumber] = useState(""),
    [details, setDetails] = useState(initial),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false),
    [suggestions, setSuggestions] = useState<ContractSuggestions | null>(null),
    [readText, setReadText] = useState(""),
    [readError, setReadError] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [active, setActive] = useState(false),
    [billingMode, setBillingMode] = useState("measured"),
    [frequency, setFrequency] = useState("once"),
    [fixedAmount, setFixedAmount] = useState(""),
    [firstDue, setFirstDue] = useState(""),
    [paymentMethod, setPaymentMethod] = useState("Boleto"),
    [startsOn, setStartsOn] = useState(""),
    [endsOn, setEndsOn] = useState(""),
    [custom, setCustom] = useState<string | null>(null),
    [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const { user } = useAuth(),
    clients = useCommercialClients(),
    qc = useQueryClient(),
    { openPdfPreview, pdfPreviewDialog } = usePdfPreview();
  const customer = clients.data?.find((c) => c.id === customerId);
  const draftDetails =
    billingMode === "fixed" && parseMoney(fixedAmount)
      ? {
          ...details,
          groups: [
            {
              id: "fixed",
              title: "Valor fixo contratado",
              items: [
                {
                  id: "fixed",
                  description:
                    frequency === "monthly" ? "Mensalidade contratual" : "Valor fixo contratual",
                  price: parseMoney(fixedAmount),
                  unit: frequency === "monthly" ? "mês" : "unidade",
                  minimum: "",
                },
              ],
            },
          ],
        }
      : details;
  const draft = customer ? independentDraft(customer, draftDetails) : "";
  const body = custom ?? draft;
  function reset() {
    setKind("generated");
    setCustomerId("");
    setSuggestions(null);
    setActive(false);
    setBillingMode("measured");
    setFrequency("once");
    setPaymentMethod("Boleto");
    setFixedAmount("");
    setFirstDue("");
    setStartsOn("");
    setEndsOn("");
    setReadText("");
    setReadError("");
    setReviewed(false);
    setNumber("");
    setDetails(initial());
    setFile(null);
    setCustom(null);
    setRequestId(crypto.randomUUID());
    setOpen(true);
  }
  async function readFile(next: File | null) {
    setActive(false);
    setNumber("");
    setCustomerId("");
    setDetails({ ...initial(), due_days: null, term_months: null });
    setCustom(null);
    setBillingMode("measured");
    setFrequency("once");
    setPaymentMethod("Boleto");
    setFixedAmount("");
    setFirstDue("");
    setStartsOn("");
    setEndsOn("");
    setFile(next);
    setReviewed(false);
    setSuggestions(null);
    setReadError("");
    setReadText("");
    if (!next) return;
    setReading(true);
    try {
      await prepareContractFile(next);
      const result = await readExternalContract(next),
        v = result.suggestions;
      setSuggestions(v);
      setBillingMode(v.billing?.mode === "fixed" ? "fixed" : "measured");
      setFrequency(v.billing?.frequency || "once");
      setFixedAmount(v.billing?.amount ? moneyInput(v.billing.amount) : "");
      setFirstDue(
        v.billing?.first_due && /^\d{4}-\d{2}-\d{2}$/.test(v.billing.first_due)
          ? v.billing.first_due
          : "",
      );
      setPaymentMethod(v.billing?.method || "Boleto");
      setStartsOn(/^\d{4}-\d{2}-\d{2}$/.test(v.starts_on || "") ? v.starts_on! : "");
      setEndsOn(/^\d{4}-\d{2}-\d{2}$/.test(v.ends_on || "") ? v.ends_on! : "");
      setReadText(result.text);
      setNumber(v.number || "");
      setDetails({
        subject: v.subject || "",
        service_address: v.address || "",
        equipment: v.equipment || "",
        scope: v.scope || "",
        payment_terms: v.payment_terms || "",
        due_days: v.due_days,
        term_months: v.term_months,
        groups: v.prices.length
          ? [
              {
                id: crypto.randomUUID(),
                title: "Valores do contrato",
                items: v.prices.map((i) => ({
                  ...i,
                  id: crypto.randomUUID(),
                  minimum: i.minimum || "",
                })),
              },
            ]
          : [],
      });
      const digits = (value: string | null | undefined) => (value || "").replace(/\D/g, "");
      const match = clients.data?.filter((c) => v.cnpj && digits(v.cnpj) === digits(c.cnpj));
      setCustomerId(match?.length === 1 ? match[0].id : "");
      toast.success("Dados sugeridos. Confira os campos com o PDF antes de cadastrar.");
    } catch (e) {
      setReadError((e as Error).message);
    } finally {
      setReading(false);
    }
  }
  async function preview() {
    if (!customer) return;
    setBusy(true);
    try {
      const blob = kind === "attached" ? file : await contractPdf(number || "Prévia", body);
      if (!blob) throw Error("Selecione o PDF.");
      openPdfPreview({
        title: "Prévia do contrato",
        fileName: file && kind === "attached" ? file.name : "Contrato.pdf",
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!customer || !user) return;
    if (kind === "generated" && /\[preencher[^\]]*\]/i.test(body)) {
      toast.error("Complete o CNPJ e o endereço no cadastro do cliente ou no texto do contrato.");
      return;
    }
    if (kind === "generated" && (!details.scope.trim() || !details.payment_terms.trim())) {
      toast.error("Preencha o escopo e as condições de pagamento.");
      return;
    }
    setBusy(true);
    let attachment = null;
    try {
      if (kind === "attached") {
        if (!reviewed) throw Error("Confira os dados do contrato antes de cadastrar.");
        if (!file) throw Error("Selecione o contrato em PDF.");
        const prepared = await prepareContractFile(file),
          path = `${user.id}/${requestId}/contract.pdf`;
        const upload = await supabase.storage
          .from("contract-attachments")
          .upload(path, prepared.bytes, { contentType: "application/pdf", upsert: false });
        // A retry keeps the same identity and PDF. Never overwrite a linked document.
        if (upload.error) {
          const existing = await supabase.storage.from("contract-attachments").download(path);
          if (existing.error) throw upload.error;
          const prior = await prepareContractFile(new File([existing.data], file.name));
          if (prior.sha256 !== prepared.sha256)
            throw Error(
              "Já existe outro arquivo nesta tentativa. Feche e abra Novo contrato para reiniciar.",
            );
        }
        const verified = await supabase.functions.invoke("verify-contract-document", {
          body: { target: requestId },
        });
        if (verified.error || verified.data?.sha256 !== prepared.sha256)
          throw Error("Não foi possível conferir o PDF salvo. Tente novamente.");
        attachment = {
          path,
          name: file.name,
          sha256: prepared.sha256,
          size: file.size,
          extracted_text: readText,
        };
      }
      const amount = parseMoney(fixedAmount);
      if (billingMode === "fixed" && (amount === null || amount <= 0 || !firstDue))
        throw Error("Confira o valor fixo e o primeiro vencimento.");
      const document =
        kind === "attached"
          ? `DOCUMENTO ANEXADO\n\nContrato ${number} - ${customer.legal_name || customer.name}.\nO documento contratual é o PDF original anexado: ${file!.name}.\nAssunto: ${details.subject}.\nEquipamentos: ${details.equipment || "A conferir pelo Operacional"}.\nEscopo: ${details.scope || "Conforme PDF anexado"}.\nSHA-256 do arquivo: ${attachment!.sha256}`
          : body;
      const id = await commercialRpc<string>("create_independent_contract", {
        target: requestId,
        customer: customerId,
        contract_number: number,
        details,
        document,
        attachment,
        activation: kind === "attached" && active ? { starts_on: startsOn, ends_on: endsOn } : null,
        billing:
          billingMode === "fixed"
            ? {
                mode: "fixed",
                frequency,
                amount_cents: Math.round(amount! * 100),
                first_due: firstDue,
                method: paymentMethod,
              }
            : null,
      });
      await Promise.all(
        [
          "contract-register",
          "pending-contract-deliveries",
          "operational-queue",
          "contract-receipts",
          "receipt-contract-sources",
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
      setOpen(false);
      onCreated(id);
      toast.success(
        kind === "attached"
          ? "Contrato anexado e disponível para validação no Operacional."
          : "Contrato criado. Continue para as assinaturas.",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const change = (key: keyof IndependentDetails, value: unknown) => {
    setDetails((d) => ({ ...d, [key]: value }));
  };
  return (
    <>
      <Button onClick={reset}>
        <FilePlus2 />
        Novo contrato
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy && !reading) setOpen(v);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle>Contrato sem proposta</DialogTitle>
          <DialogDescription>
            Vincule ao cliente e crie o documento ou anexe um contrato existente.
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={busy || reading} className="space-y-5">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["generated", "Criar no sistema", FileText],
                    ["attached", "Anexar PDF", Upload],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={kind === value}
                    onClick={() => {
                      if (value === kind) return;
                      setKind(value);
                      setReviewed(false);
                      if (value === "attached")
                        setDetails({ ...initial(), due_days: null, term_months: null });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm ${kind === value ? "border-primary bg-primary/5 text-primary" : "bg-card"}`}
                  >
                    <Icon className="size-4" />
                    {label}
                  </button>
                ))}
              </div>
              {kind === "attached" && (
                <section className="space-y-3 rounded-xl border bg-muted/20 p-4">
                  <label className="grid gap-2 text-sm font-medium">
                    Contrato enviado pelo cliente ou por terceiros
                    <Input
                      type="file"
                      accept="application/pdf,.pdf"
                      required
                      onChange={(e) => void readFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  <p className="text-xs text-muted-foreground">
                    PDF de até 20 MB. A leitura sugere os campos abaixo. O original é preservado;
                    confira as sugestões antes de salvar. A leitura é processada pela infraestrutura
                    Cloudflare do sistema.
                  </p>
                  {reading && <p role="status">Lendo o contrato e preparando as sugestões…</p>}
                  {readError && (
                    <p role="alert" className="text-sm text-destructive">
                      {readError}
                    </p>
                  )}
                  {suggestions && (
                    <div className="space-y-2 text-sm">
                      <p>
                        <strong>Cliente identificado:</strong>{" "}
                        {suggestions.client_name || "Não identificado"} {suggestions.cnpj || ""}
                      </p>
                      {!customerId && (
                        <p>
                          Selecione o cliente correto abaixo. Se ainda não existe,{" "}
                          <a
                            className="underline"
                            href="/clientes"
                            target="_blank"
                            rel="noreferrer"
                          >
                            cadastre-o em Clientes
                          </a>
                          .
                        </p>
                      )}
                      {suggestions.address && (
                        <p>
                          <strong>Endereço encontrado:</strong> {suggestions.address}
                        </p>
                      )}
                      {(suggestions.starts_on || suggestions.ends_on) && (
                        <p>
                          Vigência encontrada: {suggestions.starts_on || "início a conferir"} a{" "}
                          {suggestions.ends_on || "fim a conferir"}. Registre as datas na vigência
                          do contrato após conferir.
                        </p>
                      )}
                      {suggestions.notes.map((n, i) => (
                        <p key={i}>• {n}</p>
                      ))}
                      <details>
                        <summary className="cursor-pointer">
                          Conferir trechos usados na leitura
                        </summary>
                        {suggestions.evidence.map((e, i) => (
                          <p className="my-2 whitespace-pre-wrap" key={i}>
                            <strong>{e.field}: </strong>
                            {e.quote}
                          </p>
                        ))}
                      </details>
                    </div>
                  )}
                  {file && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        openPdfPreview({
                          title: "Contrato original",
                          fileName: file.name,
                          url: URL.createObjectURL(file),
                          revokeOnClose: true,
                        });
                      }}
                    >
                      Ver PDF original
                    </Button>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Após cadastrar, segue para validação no Operacional. Se quiser, solicite a
                    assinatura pelo sistema na tela do contrato.
                  </p>
                </section>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm sm:col-span-2">
                  Cliente
                  <select
                    required
                    aria-label="Cliente do contrato"
                    className="h-11 rounded-md border bg-background px-3"
                    value={customerId}
                    onChange={(e) => {
                      setCustomerId(e.target.value);
                      setCustom(null);
                    }}
                  >
                    <option value="">Selecione um cliente cadastrado</option>
                    {clients.data?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.legal_name || c.name}
                      </option>
                    ))}
                  </select>
                </label>
                {clients.isError && <p role="alert">Não foi possível carregar os clientes.</p>}
                <label className="grid gap-1 text-sm">
                  Número do contrato
                  <Input
                    required
                    maxLength={80}
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Prazo em meses
                  <Input
                    type="number"
                    required={kind === "generated"}
                    min={1}
                    max={999}
                    value={details.term_months ?? ""}
                    onChange={(e) =>
                      change("term_months", e.target.value === "" ? null : +e.target.value)
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm sm:col-span-2">
                  Assunto / serviço contratado
                  <Input
                    required
                    maxLength={250}
                    value={details.subject}
                    onChange={(e) => change("subject", e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm sm:col-span-2">
                  Equipamentos previstos
                  <Input
                    maxLength={250}
                    value={details.equipment}
                    onChange={(e) => change("equipment", e.target.value)}
                  />
                </label>
              </div>
              <label className="grid gap-1 text-sm">
                Endereço indicado no contrato (a confirmar no Operacional)
                <Input
                  maxLength={1000}
                  value={details.service_address}
                  onChange={(e) => change("service_address", e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Escopo dos serviços{kind === "attached" ? " (informações para o Operacional)" : ""}
                <Textarea
                  required={kind === "generated"}
                  rows={4}
                  value={details.scope}
                  onChange={(e) => change("scope", e.target.value)}
                />
              </label>
              <details open={kind === "generated"} className="rounded-xl border p-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  Preços e condições comerciais
                </summary>
                <div className="mt-4 space-y-4">
                  <PriceGroupsEditor
                    groups={details.groups}
                    onChange={(groups) => change("groups", groups)}
                    disabled={busy}
                  />
                  <label className="grid gap-1 text-sm">
                    Condições de pagamento
                    <Textarea
                      value={details.payment_terms}
                      onChange={(e) => change("payment_terms", e.target.value)}
                    />
                  </label>
                  <label className="grid max-w-xs gap-1 text-sm">
                    Prazo de cobrança após execução (dias)
                    <Input
                      type="number"
                      min={0}
                      max={999}
                      required={kind === "generated"}
                      value={details.due_days ?? ""}
                      onChange={(e) =>
                        change("due_days", e.target.value === "" ? null : +e.target.value)
                      }
                    />
                  </label>
                </div>
              </details>
              {kind === "generated" && customer && (
                <details className="rounded-xl border p-4">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Conferir ou editar o texto completo
                  </summary>
                  <p className="my-2 text-xs text-muted-foreground">
                    Ao editar aqui, o texto passa a ser manual. Confira se corresponde aos preços e
                    equipamentos preenchidos.
                  </p>
                  <Textarea
                    aria-label="Texto do novo contrato"
                    rows={12}
                    value={body}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                  {custom !== null && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setCustom(null)}>
                      Recompor com os campos
                    </Button>
                  )}
                </details>
              )}
              <section className="space-y-3 rounded-xl border p-4">
                <h3 className="text-sm font-semibold">Contas a receber</h3>
                <label className="grid gap-1 text-sm">
                  Como este contrato será cobrado?
                  <select
                    className="h-11 rounded-md border bg-background px-3"
                    value={billingMode}
                    onChange={(e) => setBillingMode(e.target.value)}
                  >
                    <option value="measured">Por execução / kg / troca / retirada</option>
                    <option value="fixed">Valor fixo acordado</option>
                  </select>
                </label>
                {billingMode === "fixed" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm">
                      Valor fixo por parcela (R$)
                      <Input
                        required
                        inputMode="decimal"
                        value={fixedAmount}
                        onChange={(e) => setFixedAmount(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Frequência
                      <select
                        aria-label="Frequência"
                        className="h-11 rounded-md border bg-background px-3"
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value)}
                      >
                        <option value="once">Cobrança única</option>
                        <option value="monthly">Mensal até o fim da vigência</option>
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">
                      Primeiro vencimento
                      <Input
                        type="date"
                        required
                        value={firstDue}
                        onChange={(e) => setFirstDue(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Forma de pagamento
                      <select
                        className="h-11 rounded-md border bg-background px-3"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                      >
                        <option>Boleto</option>
                        <option>Transferência</option>
                      </select>
                    </label>
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      As parcelas serão registradas ao ativar a vigência do contrato, após a etapa
                      de assinatura quando exigida. Confira o primeiro vencimento a lançar; parcelas
                      anteriores não são presumidas em aberto. Isso não emite boleto bancário.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Disponível no financeiro para apurar os valores após a execução ou medição.
                    Nenhum valor variável será cobrado antes da conferência.
                  </p>
                )}
              </section>
              {kind === "attached" && (
                <section className="space-y-3 rounded-xl border p-4">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => setActive(e.target.checked)}
                    />
                    Já está em vigor — cadastrar como contrato ativo
                  </label>
                  {active && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm">
                        Início da vigência
                        <Input
                          type="date"
                          required
                          max={new Date().toLocaleDateString("sv-SE", {
                            timeZone: "America/Sao_Paulo",
                          })}
                          value={startsOn}
                          onChange={(e) => setStartsOn(e.target.value)}
                        />
                      </label>
                      <label className="grid gap-1 text-sm">
                        Fim da vigência
                        <Input
                          type="date"
                          required
                          min={new Date().toLocaleDateString("sv-SE", {
                            timeZone: "America/Sao_Paulo",
                          })}
                          value={endsOn}
                          onChange={(e) => setEndsOn(e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Registra a vigência do documento recebido sem criar assinaturas. Se você
                    informou uma cobrança fixa, as parcelas serão geradas nas datas conferidas
                    acima; valores por medição aguardam a apuração.
                  </p>
                </section>
              )}
              {kind === "attached" && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    required
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  Conferi o cliente, os valores, os prazos e os equipamentos com o contrato
                  original.
                </label>
              )}
              <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!customer || (kind === "attached" && !file)}
                  onClick={() => void preview()}
                >
                  <FileText />
                  Visualizar PDF
                </Button>
                <Button disabled={!customer || !number.trim() || !details.subject.trim() || busy}>
                  {busy
                    ? "Salvando…"
                    : kind === "attached"
                      ? "Cadastrar contrato anexado"
                      : "Emitir contrato"}
                </Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
      {pdfPreviewDialog}
    </>
  );
}
