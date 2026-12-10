import { matchesCustomerMode, type DataMode } from "@/lib/test-customers";
import { PeriodFilter } from "@/components/PeriodFilter";
import { inPeriod, type Period } from "@/lib/receivables";
import { payableWeek } from "@/lib/payable-plans";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ChevronDown, ChevronRight, Paperclip } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  chargesFor,
  measureCharges,
  receiptState,
  elapsedDays,
  type Receipt,
  type RevenueSource,
} from "@/lib/contract-receipts";
import {
  type PendingDocument,
  saveReceipt,
  settleReceipt,
  filesFor,
  attach,
  downloadRevenueFile,
} from "@/lib/receipt-store";
import {
  shortDate,
  money,
  proposalCode,
  paymentTerms,
  isWaste,
  addDays,
  type WasteContent,
  type ConsultingContent,
} from "@/lib/proposals";
import { executionDays } from "@/lib/proposal-billing";
import { useContractReceipts } from "@/hooks/use-contract-receipts";
import { useFinanceToday } from "@/hooks/use-finance-today";
import { FinanceDueAlerts } from "@/components/FinanceDueAlerts";
import { dueAlertBucket, dueAlertFocus, receiptDueRow, summarizeDueAlerts, type DueAlertFocus } from "@/lib/finance-alerts";

function DocumentPicker({
  busy,
  onPick,
}: {
  busy: boolean;
  onPick: (documents: PendingDocument[]) => void;
}) {
  const [kind, setKind] = useState("Nota fiscal");
  return (
    <fieldset disabled={busy} className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm">
        Tipo de documento
        <select
          className="h-10 rounded-md border bg-background px-2"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {["Nota fiscal", "Boleto", "Fatura", "Recibo"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label className="relative inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium focus-within:ring-2">
        <Paperclip className="h-4 w-4" />
        Anexar documentos
        <input
          type="file"
          multiple
          aria-label="Anexar documentos"
          className="absolute inset-0 w-full cursor-pointer opacity-0"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (!files.length) return;
            const invalid = files.find((file) => !file.size || file.size > 8 * 1024 * 1024);
            if (invalid) {
              toast.error(`Confira o arquivo ${invalid.name}. O limite é de 8 MB por arquivo.`);
              return;
            }
            onPick(files.map((file) => ({ file, kind })));
          }}
        />
      </label>
    </fieldset>
  );
}

function ContractBillingRow({ p, scope }: { p: RevenueSource; scope: string }) {
  const [open, setOpen] = useState(false);
  const number = p.contract_number || proposalCode(p);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="grid w-full grid-cols-2 items-center gap-2 border-b px-3 py-3 text-left text-sm hover:bg-muted/50 focus-visible:outline-offset-[-2px] md:grid-cols-[1fr_2fr_1fr_1fr_1.1fr_1.3rem]"
        >
          <span className="hidden text-muted-foreground md:block" aria-label="Vencimento a definir">
            —
          </span>
          <strong className="break-words">{p.client_name}</strong>
          <span className="text-muted-foreground">
            <span className="md:hidden">Contrato </span>
            {number}
          </span>
          <span
            className="hidden text-right text-muted-foreground md:block"
            aria-label="Valor a apurar"
          >
            —
          </span>
          <span className="text-xs font-semibold text-primary">A faturar</span>
          <ChevronRight className="h-4 w-4 justify-self-end text-primary" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>Novo faturamento</DialogTitle>
        <DialogDescription>
          {p.client_name} · Contrato {number}
        </DialogDescription>
        <RevenueForm p={p} scope={scope} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RevenueForm({
  p,
  scope,
  onSaved,
}: {
  p: RevenueSource;
  scope: string;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const rows = chargesFor(p);
  const [pending, setPending] = useState<PendingDocument[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [day, setDay] = useState(p.base_date ?? "");
  const [customDue, setCustomDue] = useState("");
  const [method, setMethod] = useState("Boleto"),
    [pix, setPix] = useState("");
  const waste = isWaste(p.template) ? (p.content as WasteContent) : null;
  const days = waste ? executionDays(waste) : (p.content as ConsultingContent).due_days;
  const due = days === null ? customDue : day ? addDays(day, days) : "";
  const terms = waste
    ? paymentTerms(waste)
    : `Vencimento em ${days} dias após a emissão da nota fiscal.`;
  let lines: Receipt["lines"] = [],
    issue = "";
  try {
    lines = measureCharges(rows, quantities);
  } catch (e) {
    issue = (e as Error).message;
  }
  const total = lines.reduce((sum, l) => sum + l.cents, 0);
  const [id, setId] = useState(() => crypto.randomUUID());
  const save = useMutation({
    mutationFn: async () => {
      if (!total || !day || !due || issue || (method === "Pix" && !pix.trim()))
        throw Error("Confira os dados do faturamento.");
      await saveReceipt(
        scope,
        {
          id,
          proposal_id: p.id,
          client_id: p.client_id ?? null,
          client_name: p.client_name,
          contract_number: p.contract_number || proposalCode(p),
          terms,
          service_on: day,
          due_on: due,
          method,
          pix: method === "Pix" ? pix.trim() : "",
          lines,
          amount_cents: total,
          paid_on: null,
          created_at: new Date().toISOString(),
        },
        pending,
      );
    },
    onSuccess: async () => {
      setPending([]);
      setQuantities({});
      setId(crypto.randomUUID());
      await qc.invalidateQueries({ queryKey: ["contract-receipts", scope] });
      toast.success("Faturamento registrado.");
      onSaved?.();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <p className="text-sm">{terms}</p>
      <div className="divide-y">
        {rows.map((r) => (
          <label key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span>
              {r.label}
              <small className="block text-muted-foreground">
                {money(r.rate)} por {r.unit}
                {r.minimumText && " · mínimo: " + r.minimumText}
              </small>
            </span>
            <span className="flex items-center gap-2">
              <Input
                className="w-24"
                type="number"
                step="any"
                min="0"
                aria-label={"Quantidade de " + r.label}
                placeholder={r.freight ? "Auto" : "0"}
                value={quantities[r.id] ?? ""}
                onChange={(e) => setQuantities((q) => ({ ...q, [r.id]: e.target.value }))}
              />
              {r.unit}
            </span>
          </label>
        ))}
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label>
          {waste ? "Data da execução" : "Data de emissão da nota"}
          <Input required type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label>
          Vencimento
          <Input
            required
            type="date"
            readOnly={days !== null}
            value={due}
            onChange={(e) => setCustomDue(e.target.value)}
          />
        </label>
        <label>
          Pagamento
          <select
            className="block h-10 w-full rounded-md border px-2"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            {["Boleto", "Pix", "Transferência"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {method === "Pix" && (
          <label>
            Chave Pix
            <Input required value={pix} onChange={(e) => setPix(e.target.value)} />
          </label>
        )}
      </div>
      <section className="space-y-2 rounded-lg border p-3">
        <h3 className="font-semibold">Documentos do faturamento</h3>
        <DocumentPicker
          busy={save.isPending}
          onPick={(docs) => setPending((prev) => [...prev, ...docs])}
        />
        {pending.map((doc, i) => (
          <div key={i} className="flex items-center justify-between gap-2 text-sm">
            <span className="break-all">
              {doc.kind} · {doc.file.name}
            </span>
            <Button
              disabled={save.isPending}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPending((prev) => prev.filter((_, j) => j !== i))}
            >
              Remover
            </Button>
          </div>
        ))}
      </section>
      {lines.map((l, i) => (
        <p key={i} className="text-xs">
          {l.label} · {l.billed} {l.unit} × {money(l.rate)} = {money(l.cents / 100)}
          {l.billed !== l.quantity && " (mínimo contratado)"}
        </p>
      ))}
      {issue && <p role="alert">{issue}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong>Total {money(total / 100)}</strong>
        <Button disabled={!total || !!issue || !day || !due || save.isPending}>
          Registrar faturamento
        </Button>
      </div>
    </form>
  );
}

function ReceiptFiles({ r, scope, readOnly }: { r: Receipt; scope: string; readOnly: boolean }) {
  const files = useQuery({
    queryKey: ["receipt-files", scope, r.id],
    queryFn: () => filesFor(scope, r.id),
  });
  const upload = useMutation({
    mutationFn: (docs: PendingDocument[]) => attach(scope, r.id, docs),
    onSuccess: () => files.refetch(),
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Documentos</h4>
      {files.error && <p role="alert">{files.error.message}</p>}
      {files.data?.map((f) => (
        <Button
          key={f.id}
          size="sm"
          variant="outline"
          onClick={() => downloadRevenueFile(scope, f.id).catch((e) => toast.error(e.message))}
        >
          {f.kind} · {f.name}
        </Button>
      ))}
      {!readOnly && (
        <DocumentPicker busy={upload.isPending} onPick={(docs) => upload.mutate(docs)} />
      )}
    </div>
  );
}
function ReceiptCard({
  r,
  today,
  scope,
  readOnly,
}: {
  r: Receipt;
  today: string;
  scope: string;
  readOnly: boolean;
}) {
  const qc = useQueryClient(),
    [day, setDay] = useState(today);
  const status = receiptState(r, today);
  const settle = useMutation({
    mutationFn: () => settleReceipt(scope, r, day),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["contract-receipts", scope] }),
    onError: (e) => toast.error(e.message),
  });
  return (
    <details className="group border-b last:border-0">
      <summary
        className={`grid cursor-pointer list-none grid-cols-2 items-center gap-2 px-3 py-3 text-sm md:grid-cols-[1fr_2fr_1fr_1fr_1.1fr_1.3rem] [&::-webkit-details-marker]:hidden ${r.paid_on ? "bg-emerald-50/80 dark:bg-emerald-950/30" : status === "Em atraso" ? "bg-red-50/80 dark:bg-red-950/30" : r.due_on === today ? "bg-amber-50 dark:bg-amber-950/30" : "hover:bg-muted/50"}`}
      >
        <span className="order-3 tabular-nums md:order-none">
          <span className="md:hidden">Vence </span>
          {shortDate(r.due_on)}
        </span>
        <strong className="order-1 break-words md:order-none">{r.client_name}</strong>
        <span className="order-4 text-muted-foreground md:order-none">{r.contract_number}</span>
        <strong className="order-2 text-right tabular-nums md:order-none">
          {money(r.amount_cents / 100)}
        </strong>
        <span className="order-5 text-xs font-medium md:order-none">{status}</span>
        <ChevronDown className="order-6 h-4 w-4 justify-self-end transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-3 border-t bg-card p-4 text-sm">
        <p>{r.terms}</p>
        <p>
          {r.method}
          {r.pix && " · " + r.pix}
        </p>
        {r.lines.map((l, i) => (
          <p key={i}>
            {l.label} · {l.billed} {l.unit} · {money(l.cents / 100)}
          </p>
        ))}
        {r.paid_on ? (
          <p>
            Recebido em {shortDate(r.paid_on)} ·{" "}
            {elapsedDays(r.due_on, r.paid_on) > 0
              ? elapsedDays(r.due_on, r.paid_on) + " dias de atraso"
              : r.paid_on === r.due_on
                ? "no vencimento"
                : "antecipado"}
          </p>
        ) : (
          <>
            {status === "Em atraso" && <p>{elapsedDays(r.due_on, today)} dias em atraso</p>}
            {!readOnly && (
              <div className="flex flex-wrap items-end gap-2">
                <label>
                  Data do recebimento
                  <Input
                    type="date"
                    value={day}
                    max={today}
                    onChange={(e) => setDay(e.target.value)}
                  />
                </label>
                <Button
                  disabled={!day || day > today || settle.isPending}
                  onClick={() => settle.mutate()}
                >
                  Confirmar recebimento
                </Button>
              </div>
            )}
          </>
        )}
        <ReceiptFiles r={r} scope={scope} readOnly={readOnly} />
      </div>
    </details>
  );
}
export function ReceiptList({
  scope,
  mode = "real",
  clientOnly = false,
  contracts = [],
  contractsLoading = false,
  contractsError,
  focus,
  client,
}: {
  scope: string;
  clientOnly?: boolean;
  mode?: DataMode;
  contracts?: RevenueSource[];
  contractsLoading?: boolean;
  contractsError?: string;
  focus?: DueAlertFocus;
  client?: string;
}) {
  const today = useFinanceToday();
  const location = useLocation();
  const [period, setPeriod] = useState<Period>(() =>
    clientOnly || focus ? { kind: "all" } : { kind: "month", month: today.slice(0, 7) },
  );
  const [filter, setFilter] = useState<string>(focus || "Todos"),
    [term, setTerm] = useState(client ?? "");
  const list = useContractReceipts(scope, mode);
  const { localIds } = list;
  useEffect(() => {
    setFilter(focus || "Todos"); setTerm(client ?? "");
    setPeriod(clientOnly || focus ? { kind: "all" } : { kind: "month", month: today.slice(0, 7) });
  }, [focus, client, clientOnly, scope, location]);
  const showContracts = !clientOnly && (filter === "Todos" || filter === "A faturar");
  const matches = (name: string, number: string) =>
    [name, number].some((v) =>
      v.toLocaleLowerCase("pt-BR").includes(term.trim().toLocaleLowerCase("pt-BR")),
    );
  const pending = showContracts
    ? contracts.filter((p) => matches(p.client_name, p.contract_number || proposalCode(p)))
    : [];
  const periodRows = list.rows.filter((r) =>
    inPeriod(r.paid_on ?? r.due_on, period),
  );
  const sum = (paid: boolean) =>
    periodRows.filter((r) => Boolean(r.paid_on) === paid).reduce((a, r) => a + r.amount_cents, 0);
  const filtered = periodRows
    .filter((r) => {
      if (!matches(r.client_name, r.contract_number)) return false;
      if (dueAlertFocus(filter)) return dueAlertBucket(receiptDueRow(r), today) === filter;
      if (filter === "Hoje" || filter === "Semana" || filter === "Em aberto") return !r.paid_on;
      return filter === "Todos" || receiptState(r, today) === filter;
    })
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
  function quick(v: string) {
    setFilter(v);
    setPeriod(
      v === "Hoje"
        ? { kind: "range", from: today, to: today }
        : v === "Semana"
          ? { kind: "range", ...payableWeek(today) }
          : { kind: "all" },
    );
  }
  return (
    <section className="space-y-4">
      {!clientOnly && <FinanceDueAlerts kind="receivable"
        summary={summarizeDueAlerts(list.rows.map(receiptDueRow), today)}
        loading={list.isLoading} error={list.error}
        onSelect={(value) => { setFilter(value); setPeriod({ kind: "all" }); setTerm(""); }} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter
          value={period}
          onChange={(next) => {
            setPeriod(next);
            if (filter === "Hoje" || filter === "Semana" || dueAlertFocus(filter)) setFilter("Em aberto");
          }}
        />
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filtros rápidos de contas a receber">
        {Object.entries({
          ...(!clientOnly ? { "A faturar": "A faturar" } : {}),
          today: "A receber hoje",
          Semana: "Nesta semana",
          overdue: "Vencidas",
          upcoming: "Próximos 7 dias",
          "Em aberto": "Em aberto",
          Recebido: "Recebidas",
        }).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "default" : "outline"}
            aria-pressed={filter === value}
            onClick={() => quick(value)}
          >
            {label}
          </Button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setFilter("Todos");
            setTerm("");
            setPeriod(clientOnly ? { kind: "all" } : { kind: "month", month: today.slice(0, 7) });
          }}
        >
          Limpar filtros
        </Button>
      </div>
      {!clientOnly && (
        <section aria-label="Resumo do período" className="grid gap-3 sm:grid-cols-2">
          {["A receber em aberto", "Recebido no período"].map((label, i) => (
            <div key={label} className="rounded-xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 text-xl font-bold text-primary">
                {list.error
                  ? "Indisponível"
                  : list.isLoading
                    ? "Carregando…"
                    : money(sum(i === 1) / 100)}
              </p>
            </div>
          ))}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {clientOnly ? "Minhas faturas" : "Faturamentos"} ({filtered.length + pending.length})
        </h2>
        <Input
          className="h-9 w-full sm:w-64"
          aria-label="Buscar por cliente ou contrato"
          placeholder="Cliente ou número do contrato"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[1fr_2fr_1fr_1fr_1.1fr_1.3rem] gap-2 border-b bg-secondary px-3 py-2.5 text-xs font-semibold text-secondary-foreground md:grid"
        >
          <span>Vencimento</span>
          <span>Cliente</span>
          <span>Contrato</span>
          <span className="text-right">Valor</span>
          <span>Situação</span>
        </div>
        {pending.map((p) => (
          <ContractBillingRow
            key={p.id}
            p={p}
            scope={
              p.id === "local-demonstracao" || !matchesCustomerMode(p.client_name, "real")
                ? "demo-dec10"
                : scope
            }
          />
        ))}
        {showContracts && contractsError && (
          <p className="p-4" role="alert">
            {contractsError}
          </p>
        )}
        {showContracts && contractsLoading && <p className="p-4">Carregando contratos…</p>}
        {list.error ? (
          <p role="alert" className="p-4">
            {list.error.message}
          </p>
        ) : list.isLoading ? (
          <p className="p-4">Carregando…</p>
        ) : !filtered.length &&
          !pending.length &&
          !(showContracts && (contractsLoading || contractsError)) ? (
          <p className="p-5 text-sm text-muted-foreground">
            Nenhum faturamento para os filtros selecionados.
          </p>
        ) : (
          filtered.map((r) => (
            <ReceiptCard
              key={r.id}
              r={r}
              today={today}
              scope={localIds.has(r.id) ? "demo-dec10" : scope}
              readOnly={clientOnly}
            />
          ))
        )}
      </div>
    </section>
  );
}
