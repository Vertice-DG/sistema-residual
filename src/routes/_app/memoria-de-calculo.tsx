/**
 * Memória de cálculo em duas etapas, por cliente:
 *  - Coleta (acesso calculation_memory): local, data, resíduo, MTR, capacidade e peso.
 *    Quem só tem a Coleta nunca vê valores; para ele a coleta salva está concluída.
 *  - Valores (somente administradores): valor por kg, frete e PDF do mês. Coletas
 *    sem valores ficam pendentes; cada nova coleta avisa os administradores que
 *    marcaram "Receber avisos de coletas para valorar" em Usuários.
 * Fluxo independente do financeiro e dos contratos.
 * Tabelas: supabase/migrations/20261223120000_calculation_memories.sql e
 * 20261223130000_calculation_memory_stages.sql
 */
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, CircleDollarSign, FileText, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { usePdfPreview } from "@/components/PdfPreviewDialog";
import { supabase } from "@/integrations/supabase/client";
import { table } from "@/lib/company";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { matchesCustomerMode } from "@/lib/test-customers";
import { money, moneyInput, shortDate } from "@/lib/proposals";
import { todayInBrazil } from "@/lib/equipment-maintenance";
import {
  CAPACITY_UNITS,
  WEIGHT_UNITS,
  calculateMemory,
  monthLabel,
  monthlyStatement,
  parseDecimal,
  type CapacityUnit,
  type WeightUnit,
} from "@/lib/calculation-memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Situation = "pendentes" | "concluidas" | "todas";
export const Route = createFileRoute("/_app/memoria-de-calculo")({
  component: CalculationMemoryPage,
  validateSearch: (s: Record<string, unknown>): { situacao?: Situation } => ({
    situacao: ["pendentes", "concluidas", "todas"].includes(String(s.situacao))
      ? (String(s.situacao) as Situation)
      : undefined,
  }),
});

type Client = { id: string; name: string; legal_name: string | null };
type Memory = {
  id: string;
  client_id: string;
  location: string;
  performed_on: string;
  residue: string;
  mtr_number: string;
  equipment_capacity: number | null;
  capacity_unit: CapacityUnit | null;
  weight: number;
  weight_unit: WeightUnit;
  weight_kg: number;
  valued_at: string | null;
  created_at: string;
};
type Values = {
  memory_id: string;
  price_per_kg: number;
  freight: number;
  residue_total: number;
  total: number;
};
type Form = {
  clientId: string;
  location: string;
  performedOn: string;
  residue: string;
  mtr: string;
  capacity: string;
  capacityUnit: CapacityUnit;
  weight: string;
  weightUnit: WeightUnit;
  pricePerKg: string;
  freight: string;
};

const select =
  "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base shadow-sm md:text-sm";
const kg = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg`;
const pricePerKgLabel = (value: number) =>
  `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}/kg`;
const plain = (value: number | null) =>
  value == null ? "" : value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const emptyForm = (clientId = ""): Form => ({
  clientId,
  location: "",
  performedOn: todayInBrazil(),
  residue: "",
  mtr: "",
  capacity: "",
  capacityUnit: "m³",
  weight: "",
  weightUnit: "kg",
  pricePerKg: "",
  freight: "",
});

function CalculationMemoryPage() {
  const { hasPermission, isAdmin, loading } = useAuth();
  const mode = useDataSource()?.mode ?? "real";
  const qc = useQueryClient();
  // Valores e PDF são exclusivos dos administradores (o banco aplica a mesma regra).
  const canValue = isAdmin;
  const allowed = canValue || hasPermission("calculation_memory");
  const [clientFilter, setClientFilter] = useState("");
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const [form, setForm] = useState<Form>(emptyForm());
  const [toDelete, setToDelete] = useState<Memory | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfClient, setPdfClient] = useState("");
  const [pdfMonth, setPdfMonth] = useState(() => todayInBrazil().slice(0, 7));
  const [pdfBusy, setPdfBusy] = useState(false);
  const { openPdfPreview, pdfPreviewDialog } = usePdfPreview();

  const clientsQuery = useQuery({
    queryKey: ["calculation-memory-clients"],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("calculation_memory_clients");
      if (error) throw new Error(error.message);
      return (data ?? []) as Client[];
    },
  });
  const memoriesQuery = useQuery({
    queryKey: ["calculation-memories"],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await table("calculation_memories")
        .select(
          "id,client_id,location,performed_on,residue,mtr_number,equipment_capacity,capacity_unit,weight,weight_unit,weight_kg,valued_at,created_at",
        )
        .order("performed_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row: any) => ({
        ...row,
        equipment_capacity: row.equipment_capacity == null ? null : Number(row.equipment_capacity),
        weight: Number(row.weight),
        weight_kg: Number(row.weight_kg),
      })) as Memory[];
    },
  });
  // Valores só são consultados por quem tem o acesso Valores (o banco também bloqueia).
  const valuesQuery = useQuery({
    queryKey: ["calculation-memory-values"],
    enabled: allowed && canValue,
    queryFn: async () => {
      const { data, error } = await table("calculation_memory_totals").select("*").limit(2000);
      if (error) throw new Error(error.message);
      return new Map<string, Values>(
        (data ?? []).map((row: any): [string, Values] => [
          row.memory_id as string,
          {
            memory_id: row.memory_id,
            price_per_kg: Number(row.price_per_kg),
            freight: Number(row.freight),
            residue_total: Number(row.residue_total),
            total: Number(row.total),
          } as Values,
        ]),
      );
    },
  });
  const valuesOf = (m: Memory) => valuesQuery.data?.get(m.id);

  // Clientes de teste só aparecem no modo de teste, como no restante do sistema.
  const clients = useMemo(
    () =>
      (clientsQuery.data ?? []).filter((c) => matchesCustomerMode(c.legal_name || c.name, mode)),
    [clientsQuery.data, mode],
  );
  const clientName = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const scoped = useMemo(() => {
    const words = normalize(term.trim());
    return (memoriesQuery.data ?? []).filter(
      (m) =>
        clientName.has(m.client_id) &&
        (!clientFilter || m.client_id === clientFilter) &&
        (!words || normalize(`${m.location} ${m.residue} ${m.mtr_number}`).includes(words)),
    );
  }, [memoriesQuery.data, clientName, clientFilter, term]);
  const pendingCount = scoped.filter((m) => !m.valued_at).length;
  // Uma lista só: para quem lança valores, as pendentes vêm primeiro.
  const memories = canValue
    ? [...scoped.filter((m) => !m.valued_at), ...scoped.filter((m) => m.valued_at)]
    : scoped;
  const filteredTotal = memories.reduce((sum, m) => sum + (valuesOf(m)?.total ?? 0), 0);

  const statement = useMemo(
    () =>
      pdfClient && /^\d{4}-\d{2}$/.test(pdfMonth)
        ? monthlyStatement(
            (memoriesQuery.data ?? []).map((m) => ({ ...m, values: valuesQuery.data?.get(m.id) })),
            pdfClient,
            pdfMonth,
          )
        : null,
    [memoriesQuery.data, valuesQuery.data, pdfClient, pdfMonth],
  );
  const openPdfDialog = () => {
    setPdfClient(clientFilter);
    setPdfOpen(true);
  };
  const generatePdf = async () => {
    const client = clients.find((c) => c.id === pdfClient);
    if (!client || !statement?.rows.length) return;
    setPdfBusy(true);
    try {
      const { calculationMemoryPdf } = await import("@/lib/calculation-memory-pdf");
      const blob = calculationMemoryPdf({
        clientName: client.name,
        clientLegalName: client.legal_name,
        month: pdfMonth,
        rows: statement.rows,
        totals: statement.totals,
      });
      const slug = client.name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\w]+/g, "-")
        .replace(/^-|-$/g, "");
      setPdfOpen(false);
      openPdfPreview({
        title: "Memória de cálculo",
        subtitle: `${client.name} · ${monthLabel(pdfMonth)}`,
        fileName: `Memoria-de-calculo-${slug}-${pdfMonth}.pdf`,
        url: URL.createObjectURL(blob),
        revokeOnClose: true,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o PDF.");
    } finally {
      setPdfBusy(false);
    }
  };

  const weight = parseDecimal(form.weight);
  const pricePerKg = parseDecimal(form.pricePerKg);
  const freight = parseDecimal(form.freight);
  const capacity = parseDecimal(form.capacity);
  const preview = calculateMemory({ weight, weightUnit: form.weightUnit, pricePerKg, freight });
  const editingValued = editing && editing !== "new" ? !!editing.valued_at : false;

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["calculation-memories"] }),
      qc.invalidateQueries({ queryKey: ["calculation-memory-values"] }),
    ]);
  const save = useMutation({
    mutationFn: async () => {
      if (!form.clientId) throw new Error("Selecione o cliente.");
      if (!form.location.trim()) throw new Error("Informe o local.");
      if (!form.performedOn) throw new Error("Informe a data.");
      if (!form.residue.trim()) throw new Error("Informe o resíduo.");
      if (weight == null || weight <= 0) throw new Error("Informe o peso.");
      if (form.capacity.trim() && capacity == null)
        throw new Error("Confira a capacidade do equipamento.");
      const valuing =
        canValue && (form.pricePerKg.trim() !== "" || form.freight.trim() !== "" || editingValued);
      if (valuing && pricePerKg == null) throw new Error("Informe o valor por kg.");
      if (valuing && form.freight.trim() && freight == null)
        throw new Error("Confira o valor do frete.");
      const row = {
        client_id: form.clientId,
        location: form.location.trim(),
        performed_on: form.performedOn,
        residue: form.residue.trim(),
        mtr_number: form.mtr.trim(),
        equipment_capacity: capacity,
        capacity_unit: capacity == null ? null : form.capacityUnit,
        weight,
        weight_unit: form.weightUnit,
      };
      let id: string;
      if (editing && editing !== "new") {
        const { error } = await table("calculation_memories").update(row).eq("id", editing.id);
        if (error) throw new Error(error.message);
        id = editing.id;
      } else {
        const { data, error } = await table("calculation_memories")
          .insert(row)
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        id = data.id;
      }
      if (!valuing) return "collected" as const;
      const values = { price_per_kg: pricePerKg, freight: freight ?? 0 };
      const { error } = editingValued
        ? await table("calculation_memory_values").update(values).eq("memory_id", id)
        : await table("calculation_memory_values").insert({ memory_id: id, ...values });
      if (error) throw new Error(error.message);
      return "valued" as const;
    },
    onSuccess: (result) => {
      toast.success(
        result === "valued"
          ? "Memória de cálculo concluída."
          : canValue
            ? "Coleta salva. Ela fica pendente até receber os valores."
            : "Coleta registrada e concluída.",
      );
      setEditing(null);
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: async (target: Memory) => {
      const { error, count } = await table("calculation_memories")
        .delete({ count: "exact" })
        .eq("id", target.id);
      if (error) throw new Error(error.message);
      if (!count)
        throw new Error("Esta coleta já recebeu valores e não pode mais ser excluída por você.");
    },
    onSuccess: () => {
      toast.success("Memória de cálculo excluída.");
      setToDelete(null);
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openNew = () => {
    setForm(emptyForm(clientFilter));
    setEditing("new");
  };
  const openEdit = (m: Memory) => {
    const v = valuesOf(m);
    setForm({
      clientId: m.client_id,
      location: m.location,
      performedOn: m.performed_on,
      residue: m.residue,
      mtr: m.mtr_number,
      capacity: plain(m.equipment_capacity),
      capacityUnit: m.capacity_unit ?? "m³",
      weight: plain(m.weight),
      weightUnit: m.weight_unit,
      pricePerKg: v ? plain(v.price_per_kg) : "",
      freight: v?.freight ? moneyInput(v.freight) : "",
    });
    setEditing(m);
  };
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  if (loading) return null;
  if (!allowed)
    return (
      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <p className="text-sm text-muted-foreground">Você não tem acesso à Memória de cálculo.</p>
      </main>
    );

  const loadingList =
    memoriesQuery.isLoading || clientsQuery.isLoading || (canValue && valuesQuery.isLoading);
  const listError = memoriesQuery.error ?? clientsQuery.error ?? valuesQuery.error;

  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4 pb-28 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Memória de cálculo</h1>
          <p className="text-sm text-muted-foreground">
            {canValue
              ? "Peso × valor por kg, mais o frete, para cada coleta do cliente."
              : "Registre cada coleta do cliente com o peso. Os valores são lançados depois."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canValue && (
            <Button variant="outline" onClick={openPdfDialog}>
              <FileText className="mr-1 h-4 w-4" /> PDF do mês
            </Button>
          )}
          <Button onClick={openNew}>
            <Plus className="mr-1 h-4 w-4" /> {canValue ? "Nova memória" : "Nova coleta"}
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,16rem)_1fr]">
        <select
          aria-label="Filtrar por cliente"
          className={select}
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Buscar"
            className="pl-9"
            placeholder="Buscar por local, resíduo ou MTR"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </div>
      </div>

      {loadingList ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : listError ? (
        <p className="text-sm text-destructive">
          Não foi possível carregar as memórias de cálculo. {listError.message}
        </p>
      ) : memories.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <Calculator className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">
            {memoriesQuery.data?.length
              ? "Nenhuma memória encontrada com esse filtro."
              : "Nenhuma coleta registrada ainda."}
          </p>
          {!memoriesQuery.data?.length && (
            <Button className="mt-3" variant="outline" size="sm" onClick={openNew}>
              <Plus className="mr-1 h-4 w-4" /> Registrar a primeira
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-muted/50 px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              {memories.length} {memories.length === 1 ? "coleta" : "coletas"}
              {canValue && pendingCount > 0 && (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  {" "}
                  · {pendingCount} sem valores
                </span>
              )}
            </span>
            {canValue && (
              <span>
                Total geral{" "}
                <strong className="text-base tabular-nums">{money(filteredTotal)}</strong>
              </span>
            )}
          </div>
          <ul className="divide-y overflow-hidden rounded-lg border">
            {memories.map((m) => {
              const v = valuesOf(m);
              const pending = !m.valued_at;
              return (
                <li key={m.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{clientName.get(m.client_id)}</p>
                      <p className="text-sm text-muted-foreground">
                        {shortDate(m.performed_on)} · {m.location}
                      </p>
                    </div>
                    {canValue && v ? (
                      <p className="shrink-0 text-right font-semibold tabular-nums">
                        {money(v.total)}
                      </p>
                    ) : canValue ? (
                      <Badge className="shrink-0 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                        Pendente de valores
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm">
                    {m.residue}
                    <span className="text-muted-foreground"> · {kg(m.weight_kg)}</span>
                    {m.mtr_number && (
                      <span className="text-muted-foreground"> · MTR {m.mtr_number}</span>
                    )}
                    {m.equipment_capacity != null && (
                      <span className="text-muted-foreground">
                        {" "}
                        · Equipamento {plain(m.equipment_capacity)} {m.capacity_unit}
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {canValue && v ? (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {kg(m.weight_kg)} × {pricePerKgLabel(v.price_per_kg)} ={" "}
                        {money(v.residue_total)}
                        {" · "}Frete {money(v.freight)}
                      </p>
                    ) : canValue ? (
                      <Button size="sm" onClick={() => openEdit(m)}>
                        <CircleDollarSign className="mr-1 h-4 w-4" /> Colocar valores
                      </Button>
                    ) : (
                      <span />
                    )}
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Editar"
                        onClick={() => openEdit(m)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Excluir"
                        onClick={() => setToDelete(m)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Dialog
        open={editing != null}
        onOpenChange={(open) => !open && !save.isPending && setEditing(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing === "new"
                ? canValue
                  ? "Nova memória de cálculo"
                  : "Nova coleta"
                : canValue && !editingValued
                  ? "Colocar valores"
                  : canValue
                    ? "Editar memória de cálculo"
                    : "Editar coleta"}
            </DialogTitle>
            <DialogDescription>
              {canValue
                ? "Sem valor por kg, a coleta fica pendente. Com os valores, a memória é concluída."
                : editingValued
                  ? "Esta coleta já tem valores. Ao salvar, o financeiro é avisado da alteração."
                  : "Preencha os dados da coleta até o peso. Os valores são lançados pelo financeiro."}
            </DialogDescription>
          </DialogHeader>
          <form id="calculation-memory-form" onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cm-client">Cliente</Label>
              <select
                id="cm-client"
                required
                className={select}
                value={form.clientId}
                onChange={(e) => set({ clientId: e.target.value })}
              >
                <option value="">Selecione o cliente</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <div className="space-y-2">
                <Label htmlFor="cm-location">Local</Label>
                <Input
                  id="cm-location"
                  required
                  maxLength={300}
                  value={form.location}
                  onChange={(e) => set({ location: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cm-date">Data</Label>
                <Input
                  id="cm-date"
                  type="date"
                  required
                  value={form.performedOn}
                  onChange={(e) => set({ performedOn: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <div className="space-y-2">
                <Label htmlFor="cm-residue">Resíduo</Label>
                <Input
                  id="cm-residue"
                  required
                  maxLength={200}
                  value={form.residue}
                  onChange={(e) => set({ residue: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cm-mtr">Nº do MTR</Label>
                <Input
                  id="cm-mtr"
                  maxLength={60}
                  value={form.mtr}
                  onChange={(e) => set({ mtr: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cm-capacity">Capacidade do equipamento</Label>
                <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
                  <Input
                    id="cm-capacity"
                    inputMode="decimal"
                    placeholder="Opcional"
                    value={form.capacity}
                    onChange={(e) => set({ capacity: e.target.value })}
                  />
                  <select
                    aria-label="Unidade da capacidade"
                    className={`${select} px-2`}
                    value={form.capacityUnit}
                    onChange={(e) => set({ capacityUnit: e.target.value as CapacityUnit })}
                  >
                    {CAPACITY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="cm-weight">Peso</Label>
                <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
                  <Input
                    id="cm-weight"
                    required
                    inputMode="decimal"
                    value={form.weight}
                    onChange={(e) => set({ weight: e.target.value })}
                  />
                  <select
                    aria-label="Unidade do peso"
                    className={`${select} px-2`}
                    value={form.weightUnit}
                    onChange={(e) => set({ weightUnit: e.target.value as WeightUnit })}
                  >
                    {WEIGHT_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            {canValue && (
              <fieldset className="space-y-4 border-t pt-4">
                <legend className="sr-only">Valores</legend>
                <p className="text-sm font-medium">Valores</p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="cm-price">Valor por kg (R$)</Label>
                    <Input
                      id="cm-price"
                      inputMode="decimal"
                      placeholder="0,00"
                      autoFocus={editing !== "new" && !editingValued}
                      value={form.pricePerKg}
                      onChange={(e) => set({ pricePerKg: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cm-freight">Frete (R$)</Label>
                    <Input
                      id="cm-freight"
                      inputMode="decimal"
                      placeholder="0,00"
                      value={form.freight}
                      onChange={(e) => set({ freight: e.target.value })}
                    />
                  </div>
                </div>
                <dl className="space-y-1 rounded-lg bg-muted/50 p-4 text-sm tabular-nums">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">
                      Resíduo · {kg(preview.weightKg)} × {pricePerKgLabel(pricePerKg ?? 0)}
                    </dt>
                    <dd>{money(preview.residueTotal)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Frete</dt>
                    <dd>{money(freight ?? 0)}</dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t pt-2 text-base font-semibold">
                    <dt>Total geral</dt>
                    <dd>{money(preview.total)}</dd>
                  </div>
                </dl>
              </fieldset>
            )}
          </form>
          <DialogFooter>
            <Button variant="outline" disabled={save.isPending} onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit" form="calculation-memory-form" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : canValue ? "Salvar" : "Salvar coleta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pdfOpen} onOpenChange={(open) => !pdfBusy && setPdfOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>PDF do mês</DialogTitle>
            <DialogDescription>
              Todas as memórias concluídas do cliente no mês, com o detalhe de cada coleta e os
              totais, no papel timbrado da Residual.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pdf-client">Cliente</Label>
              <select
                id="pdf-client"
                className={select}
                value={pdfClient}
                onChange={(e) => setPdfClient(e.target.value)}
              >
                <option value="">Selecione o cliente</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pdf-month">Mês</Label>
              <Input
                id="pdf-month"
                type="month"
                value={pdfMonth}
                onChange={(e) => setPdfMonth(e.target.value)}
              />
            </div>
            {statement && (
              <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
                {statement.rows.length ? (
                  <p>
                    {statement.rows.length}{" "}
                    {statement.rows.length === 1 ? "coleta concluída" : "coletas concluídas"} ·
                    total <strong className="tabular-nums">{money(statement.totals.total)}</strong>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    Nenhuma coleta concluída deste cliente em {monthLabel(pdfMonth)}.
                  </p>
                )}
                {statement.pending > 0 && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {statement.pending}{" "}
                    {statement.pending === 1
                      ? "coleta ainda sem valores não entra"
                      : "coletas ainda sem valores não entram"}{" "}
                    no PDF.
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pdfBusy} onClick={() => setPdfOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={pdfBusy || !statement?.rows.length}
              onClick={() => void generatePdf()}
            >
              {pdfBusy ? "Gerando…" : "Gerar PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {pdfPreviewDialog}

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir esta coleta?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete &&
                `${clientName.get(toDelete.client_id)} · ${shortDate(toDelete.performed_on)} · ${toDelete.residue}. `}
              A exclusão é definitiva{canValue ? ", inclusive dos valores" : ""}.
              {!canValue && toDelete?.valued_at
                ? " Esta coleta já tem valores; o financeiro é avisado."
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (toDelete) remove.mutate(toDelete);
              }}
            >
              {remove.isPending ? "Excluindo…" : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
