import { SupplierNotes, ExpenseImport } from "@/components/receitas/SupplierNotes";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import {
  compatibleCenter,
  useCostCenters,
  useBanks,
  useFinanceCategories,
} from "@/hooks/use-cost-centers";
import { useReceiptDetails } from "@/hooks/use-receipt-details";
import { InlineRecurrenceFields } from "@/components/InlineRecurrenceFields";
import { useFinanceRecurrences } from "@/hooks/use-finance-recurrences";
import { inlineRecurrence, type InlineRecurrence } from "@/lib/finance-recurrence";
import { aggregateCardInvoices } from "@/lib/credit-cards";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useFinanceAccounts } from "@/hooks/use-finance-accounts";
import { useBillingFlowData } from "@/hooks/use-billing-flow";
import { billingAgreement } from "@/lib/billing-agreement";
import { toReceivable, inPeriod, type Period, settlementInput } from "@/lib/receivables";
import {
  localFinanceToday,
  manualFinanceRow,
  parseFinanceMoney,
  summarizeFinance,
  type FinanceRow,
  type FinanceAccount,
  type FinanceKind,
} from "@/lib/enterprise-finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PeriodFilter } from "@/components/PeriodFilter";
import { PayableAttachments } from "@/components/PayableAttachments";
import { uploadPayableAttachments } from "@/lib/payable-attachments";
import { matchesPayableStatus, payableInstallments, payableWeek } from "@/lib/payable-plans";
import { FinanceCategoryPicker } from "@/components/FinanceCategoryPicker";
import { FinanceTable } from "@/components/FinanceTable";
import { FinanceDueAlerts } from "@/components/FinanceDueAlerts";
import { dueAlertBucket, summarizeDueAlerts, type DueAlertFocus } from "@/lib/finance-alerts";
import { useFinanceToday } from "@/hooks/use-finance-today";
const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (value: string | null) =>
  value ? value.split("-").reverse().join("/") : "Sem previsão";
const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";
const accountTitles = {
  payable: "Despesas",
  receivable: "Receitas",
} as const;
type Draft = {
  requestId?: string;
  paymentMode?: "single" | "recurring" | "installments";
  parts?: number;
  alreadyPaid?: boolean;
  paidOn?: string;
  repeat?: InlineRecurrence;
  description: string;
  counterparty: string;
  category: string;
  categoryColor?: string;
  cost_center_id: string;
  bank_account_id: string;
  value: string;
  due_on: string;
  notes: string;
  kind: FinanceKind;
  old?: FinanceAccount;
  files?: File[];
};
export function EnterpriseFinance({
  kind,
  focus,
  embedded = false,
}: {
  kind: FinanceKind;
  embedded?: boolean;
  focus?: DueAlertFocus | "urgent";
}) {
  const { user } = useAuth();
  const location = useLocation();
  const payable = kind === "payable";
  const accounts = useFinanceAccounts();
  const recurring = useFinanceRecurrences();
  const credit = useCreditCards();
  const centers = useCostCenters();
  const categories = useFinanceCategories();
  const banks = useBanks();
  const [bankDraft, setBankDraft] = useState<string | null>(null);
  const receiptDetails = useReceiptDetails();
  const [classification, setClassification] = useState<{
    row: FinanceRow;
    center: string;
    bank: string;
  } | null>(null);
  const [bankFilter, setBankFilter] = useState("");
  const [centerFilter, setCenterFilter] = useState("");
  const flow = useBillingFlowData();
  const today = useFinanceToday();
  const [period, setPeriod] = useState<Period>(
      focus ? { kind: "all" } : { kind: "month", month: today.slice(0, 7) },
    ),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState<string>(focus || "all"),
    [showDeleted, setShowDeleted] = useState(false);
  // O padrão é o mês vigente. Só a chegada por um aviso abre todos os períodos, e sair
  // dela (ou trocar entre pagar e receber) volta ao padrão.
  useEffect(() => {
    setPeriod(focus ? { kind: "all" } : { kind: "month", month: localFinanceToday().slice(0, 7) });
    setStatus(focus || "all");
    setShowDeleted(false);
    if (focus) {
      setSearch("");
      setBankFilter("");
      setCenterFilter("");
    }
  }, [focus, kind, location]);
  const [uploading, setUploading] = useState(false);
  const [attachmentTarget, setAttachmentTarget] = useState<{
    accountId: string;
    description: string;
    readOnly: boolean;
    initialFiles: File[];
  } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null),
    [confirm, setConfirm] = useState<{
      row: FinanceRow;
      action: "settle" | "reopen" | "delete" | "restore";
    } | null>(null),
    [settleDate, setSettleDate] = useState(today),
    [settleBank, setSettleBank] = useState(""),
    [optimistic, setOptimistic] = useState<Record<string, string | null>>({});
  // A trava de concorrência usa updated_at: o "Desfazer" do aviso precisa da versão mais recente.
  const latestAccounts = useRef(accounts.data);
  latestAccounts.current = accounts.data;
  const active = (accounts.data || []).filter((a) => !a.deleted_at).map(manualFinanceRow);
  const billing = flow.billingFlowEntries.map((entry) => {
    const r = toReceivable(entry, today, billingAgreement(entry).requiresAgreement);
    return {
      id: `billing:${r.id}`,
      kind: "receivable" as const,
      description: `BM ${entry.bulletin} · ${entry.description}`,
      counterparty: entry.client,
      category: "Faturamento",
      costCenterId: receiptDetails.data?.find((d) => d.entry_id === r.id)?.cost_center_id,
      bankAccountId: receiptDetails.data?.find((d) => d.entry_id === r.id)?.bank_account_id,
      amountCents: Math.round(r.amount * 100),
      dueOn: r.expectedOn || r.invoiceDueOn,
      settledOn: r.receivedOn,
      source: "billing" as const,
      canSettle: r.canSettle,
      provisional: !r.confirmed,
      entry,
    };
  });
  // Reutiliza a mesma regra e a mesma baixa do Faturamento. Nunca cria cópia manual dos BMs.
  const allDetails: FinanceRow[] = [...active, ...billing];
  const all: FinanceRow[] = [
    ...active.filter((r) => !r.manual?.credit_card_id),
    ...aggregateCardInvoices(accounts.data || [], credit.cards.data || []),
    ...billing,
  ];
  const detailInScope = (r: FinanceRow) =>
    inPeriod(r.settledOn || r.dueOn, period) &&
    (!centerFilter ||
      (centerFilter === "none" ? !r.costCenterId : r.costCenterId === centerFilter)) &&
    (!bankFilter || (bankFilter === "none" ? !r.bankAccountId : r.bankAccountId === bankFilter));
  const inScope = (r: FinanceRow) =>
    r.source === "card"
      ? allDetails.some(
          (d) =>
            d.manual?.credit_card_id === r.cardId &&
            d.manual?.invoice_month === `${r.invoiceMonth}-01` &&
            detailInScope(d),
        )
      : detailInScope(r);
  const summary = summarizeFinance(
    allDetails.filter((row) => row.kind === kind && detailInScope(row)),
  );
  const missingDate = all.filter((r) => r.kind === kind && !r.dueOn && !r.settledOn).length;
  const rows = (
    showDeleted
      ? (accounts.data || [])
          .filter((a) => a.deleted_at && !a.credit_card_id && !a.recurrence_suppressed)
          .map(manualFinanceRow)
      : all
  )
    .filter(
      (r) =>
        r.kind === kind &&
        inScope(r) &&
        (!search ||
          `${r.description} ${r.counterparty} ${r.category}`
            .toLocaleLowerCase("pt-BR")
            .includes(search.toLocaleLowerCase("pt-BR"))) &&
        (status === "upcoming" ? dueAlertBucket(r, today) === "upcoming" : matchesPayableStatus(r, status, today)),
    )
    .sort((a, b) => (a.dueOn || "9999").localeCompare(b.dueOn || "9999"));
  const flowError = [
    credit.cards,
    centers,
    banks,
    receiptDetails,
    flow.servicesQuery,
    flow.movementCommissionsQuery,
    flow.cyclesQuery,
    flow.directBillingDataQuery,
    flow.billingTrackingQuery,
    flow.companiesQuery,
    flow.branchesQuery,
  ]
    .map((q) => q.error)
    .find(Boolean) as Error | undefined;
  const flowLoading = [
    credit.cards,
    flow.servicesQuery,
    flow.movementCommissionsQuery,
    flow.cyclesQuery,
    flow.directBillingDataQuery,
    flow.billingTrackingQuery,
  ].some((q) => q.isLoading);
  const busy =
    uploading ||
    banks.save.isPending ||
    recurring.deletePayableSeries.isPending ||
    accounts.save.isPending ||
    accounts.savePayable.isPending ||
    credit.settle.isPending ||
    recurring.saveInline.isPending ||
    flow.settleReceivable.isPending ||
    receiptDetails.save.isPending;
  const fail = (e: unknown) =>
    toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
  const newAccount = (initial?: Partial<Draft>) =>
    setDraft({
      requestId: crypto.randomUUID(),
      paymentMode: "single",
      parts: 2,
      description: "",
      counterparty: "",
      category: "",
      cost_center_id: "",
      bank_account_id: "",
      value: "",
      due_on: today,
      notes: "",
      kind,
      ...initial,
    });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    try {
      if (!draft.old && draft.alreadyPaid && (!draft.paidOn || draft.paidOn > today))
        throw new Error("Informe a data do pagamento, até hoje.");
      const values = {
        description: draft.description.trim(),
        counterparty: draft.counterparty.trim(),
        category: draft.category.trim(),
        cost_center_id: draft.cost_center_id || null,
        bank_account_id: draft.bank_account_id || null,
        amount_cents: parseFinanceMoney(draft.value),
        due_on: draft.due_on,
        notes: draft.notes,
        kind: draft.kind,
        ...(!draft.old && draft.kind === "payable" && draft.alreadyPaid
          ? { settled_on: draft.paidOn }
          : {}),
      };
      if (draft.kind === "payable") {
        const installment = !draft.old && draft.paymentMode === "installments";
        if (installment) payableInstallments(values.amount_cents, draft.parts ?? 2, values.due_on);
        const accountId = await accounts.savePayable.mutateAsync({
          old: draft.old,
          values,
          parts: installment ? (draft.parts ?? 2) : undefined,
          requestId: draft.requestId,
          color:
            draft.categoryColor ||
            categories.data?.find((c) => c.name === draft.category)?.color ||
            "#16a34a",
          repeat:
            (!draft.old && draft.paymentMode === "single") || draft.old?.payable_plan_id
              ? inlineRecurrence()
              : draft.repeat || inlineRecurrence(),
        });
        if (draft.files?.length) {
          setUploading(true);
          const failed = await uploadPayableAttachments(accountId, draft.files);
          setUploading(false);
          if (failed.length) {
            setAttachmentTarget({
              accountId,
              description: values.description,
              readOnly: false,
              initialFiles: failed.map(({ file }) => file),
            });
            toast.error(`Conta salva. ${failed[0].file.name} — ${failed[0].message}`);
            setDraft(null);
            return;
          }
        }
      } else
        await accounts.save.mutateAsync({
          old: draft.old,
          values: {
            description: draft.description.trim(),
            counterparty: draft.counterparty.trim(),
            category: draft.category.trim(),
            cost_center_id: draft.cost_center_id || null,
            bank_account_id: draft.bank_account_id || null,
            amount_cents: parseFinanceMoney(draft.value),
            due_on: draft.due_on,
            notes: draft.notes,
            kind: draft.kind,
          },
        });
      setDraft(null);
      toast.success("Lançamento salvo no Financeiro.");
    } catch (e) {
      fail(e);
    }
  };
  const paint = async (id: string, settledOn: string | null, write: () => Promise<void>) => {
    setOptimistic((current) => ({ ...current, [id]: settledOn }));
    try {
      await write();
    } finally {
      setOptimistic(({ [id]: _done, ...rest }) => rest);
    }
  };
  const setManualSettled = (row: FinanceRow, settledOn: string | null) =>
    paint(row.id, settledOn, async () => {
      const old = latestAccounts.current?.find((a) => a.id === row.manual?.id);
      if (!old) throw new Error("Lançamento não encontrado.");
      await accounts.save.mutateAsync({ old, values: { settled_on: settledOn } });
    });
  const setCardSettled = (row: FinanceRow, settledOn: string | null, bank: string | null) =>
    paint(row.id, settledOn, () =>
      credit.settle.mutateAsync({
        cardId: row.cardId!,
        month: row.invoiceMonth!,
        date: settledOn,
        bank,
        total: row.amountCents,
      }),
    );
  // Um clique registra a baixa com a data de hoje; o aviso oferece desfazer na hora.
  const quickToggle = async (row: FinanceRow) => {
    const openDialog = (action: "settle" | "reopen", bank = "") => {
      setSettleDate(today);
      setSettleBank(bank);
      setConfirm({ row, action });
    };
    try {
      if (row.source === "billing") return openDialog(row.settledOn ? "reopen" : "settle");
      if (row.source === "card") {
        // Desfazer limpa todas as baixas da fatura, então pede confirmação.
        if (row.settledOn) return openDialog("reopen");
        const defaultBank = credit.cards.data?.find((c) => c.id === row.cardId)?.bank_account_id;
        const bank = banks.data?.find((b) => b.id === defaultBank && b.active);
        if (!bank) return openDialog("settle", "");
        await setCardSettled(row, today, bank.id);
        toast.success(`Fatura paga em ${date(today)} pela conta ${bank.name}.`, {
          // Com pagamento parcial anterior, desfazer apagaria também aquelas baixas.
          action: row.paidCents
            ? undefined
            : {
                label: "Desfazer",
                onClick: () => void setCardSettled(row, null, null).catch(fail),
              },
        });
        return;
      }
      const previous = row.settledOn;
      const next = previous ? null : today;
      await setManualSettled(row, next);
      toast.success(next ? `Baixa registrada em ${date(next)}.` : "Baixa desfeita.", {
        action: {
          label: "Desfazer",
          onClick: () => void setManualSettled(row, previous).catch(fail),
        },
      });
    } catch (e) {
      fail(e);
    }
  };
  const seriesToDelete =
    confirm?.action === "delete" && confirm.row.manual?.recurrence_id
      ? recurring.data?.find((rule) => rule.id === confirm.row.manual?.recurrence_id)
      : undefined;
  const deleteSeries = async () => {
    if (!seriesToDelete) return;
    try {
      const removed = await recurring.deletePayableSeries.mutateAsync(seriesToDelete);
      setConfirm(null);
      toast.success(
        removed === 1
          ? "Série excluída. Uma conta foi movida para Excluídas."
          : `Série excluída. ${removed} contas foram movidas para Excluídas.`,
      );
    } catch (error) {
      fail(error);
    }
  };
  const execute = async () => {
    if (!confirm) return;
    try {
      const { row, action } = confirm;
      if (row.source === "card") {
        await setCardSettled(
          row,
          action === "settle" ? settleDate : null,
          action === "settle" ? settleBank : null,
        );
      } else if (row.source === "billing") {
        const b = billing.find((b) => b.id === row.id);
        if (!b) throw new Error("Atualize para conferir este recebível.");
        const values = settlementInput(
          b.entry,
          action === "settle" ? settleDate : null,
          billingAgreement(b.entry).requiresAgreement,
        );
        if (!values) throw new Error("Confira o valor no Faturamento antes de registrar a baixa.");
        await flow.settleReceivable.mutateAsync({ entry: b.entry, ...values });
      } else {
        if (!row.manual) throw new Error("Lançamento não encontrado.");
        await accounts.save.mutateAsync({
          old: row.manual,
          values:
            action === "delete"
              ? { deleted_at: new Date().toISOString() }
              : action === "restore"
                ? { deleted_at: null }
                : { settled_on: action === "settle" ? settleDate : null },
        });
      }
      setConfirm(null);
      toast.success(
        action === "delete"
          ? "Lançamento excluído. Você pode restaurá-lo."
          : action === "restore"
            ? "Lançamento restaurado."
            : "Baixa atualizada.",
      );
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div
      className={
        embedded ? "min-w-0 space-y-5 pt-3" : "mx-auto min-w-0 max-w-[1500px] space-y-5 p-4 sm:p-6"
      }
    >
      {!embedded && (
        <header>
          <h1 className="text-3xl font-bold">{accountTitles[kind]}</h1>
        </header>
      )}
      <FinanceDueAlerts kind={kind}
        summary={summarizeDueAlerts(all.filter((r) => r.kind === kind), today)}
        loading={accounts.isLoading || flowLoading} error={accounts.error || flowError}
        onSelect={(value) => {
          setStatus(value); setPeriod({ kind: "all" }); setSearch("");
          setBankFilter(""); setCenterFilter(""); setShowDeleted(false);
        }} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter value={period} onChange={setPeriod} />
        <Button onClick={() => newAccount()}>
          <Plus className="mr-2 h-4 w-4" />
          {payable ? "Nova Despesa" : "Nova conta a receber"}
        </Button>
      </div>
      {payable && user && <SupplierNotes scope={user.id} onBill={(n,f)=>newAccount({
        description:n.description,counterparty:n.counterparty,value:n.value,due_on:n.due_on || today,
        files:[f],notes:"Nota de "+n.kind.toLowerCase()+" · "+n.description+" · Ref. "+n.id
      })}/>}
      {payable && (
        <div className="flex flex-wrap gap-2" aria-label="Filtros rápidos de contas a pagar">
          {(
            [
              ["today", "A pagar hoje"],
              ["week", "Nesta semana"],
              ["overdue", "Vencidas"],
              ["open", "Em aberto"],
              ["settled", "Pagas"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={status === value ? "default" : "outline"}
              aria-pressed={status === value}
              onClick={() => {
                setShowDeleted(false);
                setStatus(value);
                setPeriod(
                  value === "today"
                    ? { kind: "range", from: today, to: today }
                    : value === "week"
                      ? { kind: "range", ...payableWeek(today) }
                      : { kind: "all" },
                );
              }}
            >
              {label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setStatus("all");
              setPeriod({ kind: "month", month: today.slice(0, 7) });
              setShowDeleted(false);
            }}
          >
            Limpar filtros
          </Button>
        </div>
      )}
      {(accounts.error || flowError) && (
        <div
          role="alert"
          className="rounded border border-destructive bg-destructive/5 p-3 text-sm"
        >
          Não foi possível carregar todos os valores. Os totais podem estar incompletos.{" "}
          {accounts.error?.message || flowError?.message}
        </div>
      )}
      <section aria-label="Resumo do período" className="grid gap-3 sm:grid-cols-2">
        {[
          [
            payable ? "A pagar em aberto" : "A receber em aberto",
            payable ? summary.openOut : summary.openIn,
          ],
          [
            payable ? "Pago no período" : "Recebido no período",
            payable ? summary.paid : summary.received,
          ],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-bold text-primary">
              {accounts.error || flowError
                ? "Indisponível"
                : flowLoading || accounts.isLoading
                  ? "Carregando…"
                  : money(Number(value))}
            </p>
          </div>
        ))}
      </section>
      {missingDate > 0 && (
        <Button
          variant="link"
          className="h-auto px-0 text-xs"
          onClick={() => {
            setPeriod({ kind: "all" });
            setStatus("open");
            setShowDeleted(false);
          }}
        >
          {missingDate} conta(s) sem previsão. Ver todos os períodos
        </Button>
      )}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">
            {accountTitles[kind]} ({rows.length})
          </h2>
          <Input
            aria-label="Buscar conta"
            placeholder="Descrição, cliente ou fornecedor"
            className="h-9 w-64"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {!payable && (
            <>
              <select
                aria-label="Filtrar por centro de custo"
                className={`${selectClass} h-9 w-auto max-w-52`}
                value={centerFilter}
                onChange={(e) => setCenterFilter(e.target.value)}
              >
                <option value="">Todos os centros</option>
                <option value="none">Sem centro de custo</option>
                {(centers.data || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.active ? "" : " (desativado)"}
                  </option>
                ))}
              </select>
            </>
          )}
          <select
            aria-label="Filtrar por banco"
            className={`${selectClass} h-9 w-auto max-w-52`}
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
          >
            <option value="">Todos os bancos</option>
            <option value="none">Banco não informado</option>
            {(banks.data || []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.active ? "" : " (desativado)"}
              </option>
            ))}
          </select>
          <select
            aria-label="Situação da conta"
            className={`${selectClass} h-9 w-auto`}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {payable && (
              <>
                <option value="today">A pagar hoje</option>
                <option value="week">A pagar nesta semana</option>
              </>
            )}
            <option value="all">Todas as situações</option>
            <option value="open">Em aberto</option>
            <option value="urgent">Vencidas e de hoje</option>
            <option value="upcoming">Próximos 7 dias</option>
            <option value="overdue">Vencidas</option>
            <option value="settled">{payable ? "Pagas" : "Recebidas"}</option>
          </select>
          <Button variant="outline" size="sm" onClick={() => setShowDeleted(!showDeleted)}>
            {showDeleted ? "Ver ativas" : "Excluídas"}
          </Button>
        </div>
        <FinanceTable
          rows={rows}
          kind={kind}
          today={today}
          showDeleted={showDeleted}
          centers={centers.data}
          showCostCenters={!payable}
          categories={categories.data}
          banks={banks.data}
          pending={optimistic}
          busy={busy}
          classifyDisabled={receiptDetails.isLoading || !!receiptDetails.error}
          editDisabled={recurring.isLoading || !!recurring.error}
          onToggle={(row) => void quickToggle(row)}
          onChangeDate={(row) => {
            setSettleDate(row.settledOn || today);
            setConfirm({ row, action: "settle" });
          }}
          onClassify={(row) =>
            setClassification({
              row,
              center: row.costCenterId || "",
              bank: row.bankAccountId || "",
            })
          }
          onEdit={(row) =>
            setDraft({
              paymentMode: row.manual?.recurrence_id ? "recurring" : "single",
              repeat: inlineRecurrence(
                recurring.data?.find((r) => r.id === row.manual?.recurrence_id),
              ),
              old: row.manual,
              kind: row.kind,
              description: row.description,
              counterparty: row.counterparty,
              category: row.category,
              categoryColor:
                categories.data?.find((c) => c.name === row.category)?.color || "#16a34a",
              cost_center_id: row.costCenterId || "",
              bank_account_id: row.bankAccountId || "",
              value: (row.amountCents / 100).toFixed(2).replace(".", ","),
              due_on: row.dueOn || today,
              notes: row.manual!.notes,
            })
          }
          onAttachments={(row) => {
            if (!row.manual) return;
            setAttachmentTarget({
              accountId: row.manual.id,
              description: row.description,
              readOnly: !!row.manual.deleted_at,
              initialFiles: [],
            });
          }}
          onDelete={(row) => setConfirm({ row, action: "delete" })}
          onRestore={(row) => setConfirm({ row, action: "restore" })}
        />
        {!rows.length && (
          <p className="p-5 text-center text-sm text-muted-foreground">
            {accounts.isLoading || flowLoading
              ? "Carregando contas…"
              : "Nenhuma conta nesta seleção."}
          </p>
        )}
        {!payable && (
          <p className="text-xs text-muted-foreground">
            Os recebíveis do Faturamento aparecem automaticamente. Cadastre manualmente somente
            receitas adicionais, para não duplicar o mesmo recebimento.
          </p>
        )}
      </section>
      <Dialog
        open={!!classification}
        onOpenChange={(open) => {
          if (!open && !busy) setClassification(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{payable ? "Banco da despesa" : "Centro de custo e banco"}</DialogTitle>
          <DialogDescription>
            {classification?.row.description}. Classificação opcional deste lançamento, inclusive
            após a baixa. Não altera o valor, a data ou a nota do Faturamento.
          </DialogDescription>
          {classification && (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const { row, center, bank } = classification;
                  if (row.manual) {
                    await accounts.save.mutateAsync({
                      old: row.manual,
                      values: { cost_center_id: center || null, bank_account_id: bank || null },
                    });
                  } else {
                    const b = billing.find((b) => b.id === row.id);
                    if (!b) throw new Error("Atualize para conferir este recebimento.");
                    await receiptDetails.save.mutateAsync({
                      old: receiptDetails.data?.find((d) => d.entry_id === b.entry.id),
                      values: {
                        entry_id: b.entry.id,
                        cycle_id: b.entry.cycleId,
                        cost_center_id: center || null,
                        bank_account_id: bank || null,
                      },
                    });
                  }
                  setClassification(null);
                  toast.success(
                    payable
                      ? "Banco salvo nesta despesa."
                      : "Centro e banco salvos neste lançamento.",
                  );
                } catch (e) {
                  fail(e);
                }
              }}
            >
              {!payable && (
                <>
                  <div>
                    <Label htmlFor="receipt-center">Centro de custo</Label>
                    <select
                      id="receipt-center"
                      className={selectClass}
                      value={classification.center}
                      onChange={(e) =>
                        setClassification({ ...classification, center: e.target.value })
                      }
                    >
                      <option value="">Sem centro de custo</option>
                      {(centers.data || [])
                        .filter(
                          (c) =>
                            (c.active && compatibleCenter(c, classification.row.kind)) ||
                            c.id === classification.center,
                        )
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.active ? "" : " (desativado)"}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}
              <div>
                <Label htmlFor="receipt-bank">
                  {classification.row.kind === "receivable"
                    ? "Banco / conta em que entrou"
                    : "Banco / conta de saída"}
                </Label>
                <select
                  id="receipt-bank"
                  className={selectClass}
                  value={classification.bank}
                  onChange={(e) => setClassification({ ...classification, bank: e.target.value })}
                >
                  <option value="">Não informado</option>
                  {(banks.data || [])
                    .filter((b) => b.active || b.id === classification.bank)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {b.active ? "" : " (desativado)"}
                      </option>
                    ))}
                </select>
              </div>
              <p className="text-xs text-muted-foreground">
                O banco é apenas identificado; nenhuma movimentação bancária é executada.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setClassification(null)}
                >
                  Cancelar
                </Button>
                <Button
                  disabled={
                    busy || centers.isLoading || banks.isLoading || !!centers.error || !!banks.error
                  }
                >
                  Salvar classificação
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!draft}
        onOpenChange={(v) => {
          if (!v && !busy) setDraft(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle>
            {draft?.kind === "payable"
              ? draft.old
                ? "Editar Despesa"
                : "Nova Despesa"
              : draft?.old
                ? "Editar conta a receber"
                : "Nova conta a receber"}
          </DialogTitle>
          <DialogDescription>
            {draft?.old?.recurrence_id
              ? "Você está editando somente esta ocorrência. Use Repetir esta despesa para escolher entre alterar somente esta conta ou as próximas."
              : draft?.old?.payable_plan_id
                ? "As alterações afetam somente esta parcela. As demais parcelas são preservadas."
                : "Escolha uma conta avulsa, uma despesa recorrente ou um parcelamento."}
          </DialogDescription>
          {draft && (
            <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
              {payable && !draft.old && <div className="sm:col-span-2"><ExpenseImport label="Ler boleto para conferir os campos" onFile={(file,fields)=>{
                setDraft(current => current && current.requestId === draft.requestId ? {...current,
                  description:current.description || fields.description || file.name,counterparty:current.counterparty || fields.counterparty || "",
                  value:fields.value || current.value,due_on:fields.due_on || current.due_on,
                  files:[...(current.files ?? []),file]} : current);
              }}/></div>}

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="finance-description">Descrição</Label>
                <Input
                  id="finance-description"
                  required
                  maxLength={500}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="finance-value">
                  {draft.paymentMode === "installments" ? "Valor total (R$)" : "Valor (R$)"}
                </Label>
                <Input
                  id="finance-value"
                  inputMode="decimal"
                  required
                  placeholder="1.500,00"
                  value={draft.value}
                  onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="finance-due">Vencimento</Label>
                <Input
                  id="finance-due"
                  disabled={!!draft.old?.recurrence_id && draft.repeat?.scope === "future"}
                  type="date"
                  required
                  value={draft.due_on}
                  onChange={(e) => setDraft({ ...draft, due_on: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="finance-party">
                  {draft.kind === "payable" ? "Fornecedor / favorecido" : "Cliente / origem"}
                </Label>
                <Input
                  id="finance-party"
                  maxLength={500}
                  value={draft.counterparty}
                  onChange={(e) => setDraft({ ...draft, counterparty: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="finance-category">Categoria</Label>
                <FinanceCategoryPicker
                  value={draft.category}
                  color={draft.categoryColor || "#16a34a"}
                  categories={categories.data || []}
                  disabled={busy || categories.isLoading || !!categories.error}
                  onChange={(category, categoryColor) =>
                    setDraft({ ...draft, category, categoryColor })
                  }
                />
                {categories.error && (
                  <p role="alert" className="text-xs text-destructive">
                    Não foi possível carregar as categorias. Tente novamente.
                  </p>
                )}
              </div>
              {!payable && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="finance-center">Centro de custo</Label>
                    <select
                      id="finance-center"
                      className={selectClass}
                      value={draft.cost_center_id}
                      onChange={(e) => setDraft({ ...draft, cost_center_id: e.target.value })}
                    >
                      <option value="">Sem centro de custo</option>
                      {(centers.data || [])
                        .filter(
                          (c) =>
                            (c.active && compatibleCenter(c, draft.kind)) ||
                            c.id === draft.cost_center_id,
                        )
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.active ? "" : " (desativado)"}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="finance-bank">
                  Banco / conta {draft.kind === "receivable" ? "de entrada" : "de saída"}
                </Label>
                <select
                  id="finance-bank"
                  className={selectClass}
                  value={draft.bank_account_id}
                  onChange={(e) => setDraft({ ...draft, bank_account_id: e.target.value })}
                >
                  <option value="">Não informado</option>
                  {(banks.data || [])
                    .filter((b) => b.active || b.id === draft.bank_account_id)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {b.active ? "" : " (desativado)"}
                      </option>
                    ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="h-auto px-0 text-xs"
                  disabled={busy}
                  onClick={() => setBankDraft("")}
                >
                  + Cadastrar banco / conta
                </Button>
              </div>
              {draft.kind === "payable" && !draft.old && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="finance-payment-mode">Forma de lançamento</Label>
                  <select
                    id="finance-payment-mode"
                    className={selectClass}
                    disabled={busy}
                    value={draft.paymentMode || "single"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        paymentMode: e.target.value as Draft["paymentMode"],
                        repeat: { ...inlineRecurrence(), enabled: e.target.value === "recurring" },
                      })
                    }
                  >
                    <option value="single">Conta avulsa</option>
                    <option value="recurring">Despesa recorrente</option>
                    <option value="installments">Parcelamento</option>
                  </select>
                </div>
              )}
              {draft.kind === "payable" && !draft.old && draft.paymentMode === "installments" && (
                <div className="space-y-3 rounded-lg border bg-muted/20 p-3 sm:col-span-2">
                  <Label htmlFor="finance-parts">Número de parcelas mensais</Label>
                  <Input
                    id="finance-parts"
                    type="number"
                    min={2}
                    max={120}
                    step={1}
                    required
                    value={draft.parts ?? 2}
                    disabled={busy}
                    onChange={(e) => setDraft({ ...draft, parts: Number(e.target.value) })}
                  />
                  <InstallmentPreview
                    value={draft.value}
                    count={draft.parts ?? 2}
                    due={draft.due_on}
                  />
                  <p className="text-xs text-muted-foreground">
                    O valor total será dividido entre as parcelas. O vencimento informado é o da
                    primeira parcela. Cada parcela tem sua própria baixa. Os anexos enviados agora
                    ficam na primeira parcela; as demais também permitem anexar arquivos.
                  </p>
                </div>
              )}
              {draft.kind === "payable" &&
                !draft.old?.payable_plan_id &&
                (draft.paymentMode === "recurring" || !!draft.old) && (
                  <div className="sm:col-span-2">
                    <InlineRecurrenceFields
                      value={draft.repeat || inlineRecurrence()}
                      onChange={(repeat) => setDraft({ ...draft, repeat })}
                      existing={!!draft.old?.recurrence_id}
                      start={draft.due_on}
                      disabled={busy}
                    />
                  </div>
                )}
              {draft.kind === "payable" && !draft.old && (
                <section
                  className="space-y-3 rounded-lg border bg-emerald-50/40 p-3 dark:bg-emerald-950/20 sm:col-span-2"
                  aria-label="Pagamento da despesa"
                >
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={!!draft.alreadyPaid}
                      disabled={busy}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          alreadyPaid: event.target.checked,
                          paidOn: draft.paidOn || today,
                        })
                      }
                    />
                    {draft.paymentMode === "installments" ? "Primeira parcela já paga" : "Já paga"}
                  </label>
                  {draft.alreadyPaid && (
                    <div className="space-y-1.5">
                      <Label htmlFor="finance-paid-on">Data do pagamento</Label>
                      <Input
                        id="finance-paid-on"
                        type="date"
                        required
                        max={today}
                        disabled={busy}
                        value={draft.paidOn || ""}
                        onChange={(event) => setDraft({ ...draft, paidOn: event.target.value })}
                      />
                    </div>
                  )}
                  {draft.alreadyPaid &&
                    (draft.paymentMode === "installments" || draft.paymentMode === "recurring") && (
                      <p className="text-xs text-muted-foreground">
                        A baixa será registrada somente{" "}
                        {draft.paymentMode === "installments"
                          ? "na primeira parcela"
                          : "nesta ocorrência"}
                        . As próximas continuarão em aberto.
                      </p>
                    )}
                </section>
              )}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="finance-notes">Observações</Label>
                <textarea
                  id="finance-notes"
                  rows={2}
                  className="w-full rounded-md border bg-background p-2 text-sm"
                  maxLength={10000}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </div>
              {draft.kind === "payable" && !draft.old && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="finance-new-attachments">Notas e boletos anexados (até 15 MB por arquivo)</Label>
                  <Input
                    id="finance-new-attachments"
                    type="file"
                    multiple
                    disabled={busy}
                    onChange={(event) =>
                      setDraft({ ...draft, files: [...draft.files ?? [], ...Array.from(event.currentTarget.files || [])] })
                    }
                  />
                  {draft.files?.map((f,i)=><div className="flex items-center gap-2 text-sm" key={i}>{f.name}<Button size="sm" variant="ghost" type="button" onClick={()=>setDraft({...draft,files:draft.files?.filter((_,j)=>j!==i)})}>Remover</Button></div>)}
                </div>
              )}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setDraft(null)}
                >
                  Cancelar
                </Button>
                <Button disabled={busy || recurring.isLoading || !!recurring.error}>
                  {busy ? "Salvando…" : payable ? "Salvar despesa" : "Salvar conta"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={bankDraft !== null}
        onOpenChange={(open) => {
          if (!open && !banks.save.isPending) setBankDraft(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Cadastrar banco / conta</DialogTitle>
          <DialogDescription>
            O cadastro ficará salvo nas Configurações e será selecionado nesta despesa.
          </DialogDescription>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!bankDraft?.trim()) return;
              try {
                const id = await banks.save.mutateAsync({ values: { name: bankDraft.trim() } });
                setDraft((current) => (current ? { ...current, bank_account_id: id } : current));
                setBankDraft(null);
                toast.success("Banco / conta cadastrado.");
              } catch (error) {
                fail(error);
              }
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="inline-bank-name">Nome do banco / conta</Label>
              <Input
                autoFocus
                required
                maxLength={120}
                id="inline-bank-name"
                placeholder="Ex.: Itaú — Conta principal"
                value={bankDraft || ""}
                disabled={banks.save.isPending}
                onChange={(event) => setBankDraft(event.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={banks.save.isPending}
                onClick={() => setBankDraft(null)}
              >
                Cancelar
              </Button>
              <Button disabled={banks.save.isPending || !bankDraft?.trim()}>
                {banks.save.isPending ? "Salvando…" : "Salvar banco / conta"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!confirm}
        onOpenChange={(v) => {
          if (!v && !busy) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {confirm?.action === "settle"
              ? confirm.row.settledOn
                ? "Alterar data da baixa"
                : "Registrar baixa"
              : confirm?.action === "reopen"
                ? "Desfazer baixa?"
                : confirm?.action === "delete"
                  ? "Excluir conta?"
                  : "Restaurar conta?"}
          </DialogTitle>
          <DialogDescription>
            {confirm?.row.description} · {confirm && money(confirm.row.amountCents)}.{" "}
            {confirm?.action === "delete"
              ? seriesToDelete
                ? "Você pode excluir só esta conta ou a série inteira. Excluir a série encerra a geração e move todas as contas em aberto para Excluídas, inclusive as vencidas. Os pagamentos registrados ficam no histórico."
                : "A conta sairá do comparativo e ficará recuperável em Excluídas."
              : confirm?.row.source === "card"
                ? confirm.action === "reopen"
                  ? "As baixas desta fatura serão desfeitas e os valores voltarão ao contas a pagar. Nenhum dinheiro será movimentado."
                  : "Este cartão não tem conta padrão ativa. Informe de qual conta a fatura saiu. Nenhum dinheiro será movimentado."
                : "Confira antes de salvar. A baixa de um recebível do Faturamento é compartilhada com aquela tela."}
          </DialogDescription>
          {confirm?.action === "settle" && (
            <div className="space-y-1">
              <Label htmlFor="finance-settlement">
                Data {confirm.row.kind === "payable" ? "do pagamento" : "do recebimento"}
              </Label>
              <Input
                id="finance-settlement"
                type="date"
                max={today}
                value={settleDate}
                onChange={(e) => setSettleDate(e.target.value)}
              />
            </div>
          )}
          {confirm?.action === "settle" && confirm.row.source === "card" && (
            <div className="space-y-1">
              <Label htmlFor="finance-settlement-bank">Conta bancária de saída</Label>
              <select
                id="finance-settlement-bank"
                className={selectClass}
                value={settleBank}
                onChange={(e) => setSettleBank(e.target.value)}
              >
                <option value="">Selecione a conta</option>
                {(banks.data || [])
                  .filter((b) => b.active)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
              <Link to="/bancos" className="text-xs text-primary underline underline-offset-2">
                Cadastrar conta em Bancos e contas
              </Link>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
              Cancelar
            </Button>
            <Button
              disabled={
                busy ||
                (confirm?.action === "settle" &&
                  (!settleDate ||
                    settleDate > today ||
                    (confirm.row.source === "card" && !settleBank)))
              }
              onClick={() => void execute()}
            >
              {busy ? "Salvando…" : seriesToDelete ? "Excluir só esta conta" : "Confirmar"}
            </Button>
            {seriesToDelete && (
              <Button
                variant="destructive"
                disabled={busy || recurring.isFetching || !!recurring.error}
                onClick={() => void deleteSeries()}
              >
                Excluir série inteira
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {attachmentTarget && (
        <PayableAttachments
          key={attachmentTarget.accountId}
          {...attachmentTarget}
          onClose={() => setAttachmentTarget(null)}
        />
      )}
    </div>
  );
}

function InstallmentPreview({ value, count, due }: { value: string; count: number; due: string }) {
  try {
    const parts = payableInstallments(parseFinanceMoney(value), count, due);
    return (
      <div className="max-h-40 space-y-1 overflow-y-auto text-sm" aria-label="Prévia das parcelas">
        {parts.map((p) => (
          <p key={p.number}>
            {p.number}/{count} · {date(p.dueOn)} · {money(p.amountCents)}
          </p>
        ))}
      </div>
    );
  } catch (error) {
    return (
      <p className="text-xs text-muted-foreground">
        {error instanceof Error ? error.message : "Confira o parcelamento."}
      </p>
    );
  }
}
