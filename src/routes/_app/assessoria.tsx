import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDataSource } from "@/hooks/use-data-source";
import { useAuth } from "@/hooks/use-auth";
import { matchesCustomerMode } from "@/lib/test-customers";
import {
  advisoryRpc,
  useAdvisoryReports,
  useAdvisoryReport,
  useAdvisoryEntries,
} from "@/hooks/use-advisory";
import {
  MONTHS,
  FIELD_KEYS,
  FIELD_LABELS,
  displayCell,
  displayCode,
  summarizeEntries,
  type AdvisoryEntry,
  type AdvisoryReport,
  type ReportListItem,
} from "@/lib/advisory";
import { EntryEditor } from "@/components/advisory/EntryEditor";
import {
  matchesEntryFilter,
  parseEntryFilter,
  validEntryFilter,
  type AlertKind,
  type EntryFilter,
} from "@/lib/advisory-dashboard";
import { WorkbookSource } from "@/components/advisory/WorkbookSource";
import { DerivedReports } from "@/components/advisory/DerivedReports";
export const Route = createFileRoute("/_app/assessoria")({
  validateSearch: (search: Record<string, unknown>) => ({
    relatorio:
      typeof search.relatorio === "string" && /^[\da-f-]{36}$/i.test(search.relatorio)
        ? search.relatorio
        : undefined,
    ...parseEntryFilter(search),
  }),
  component: AdvisoryPage,
});
function AdvisoryPage() {
  const { hasPermission } = useAuth();
  const reports = useAdvisoryReports(),
    { relatorio, ...filter } = Route.useSearch(),
    navigate = Route.useNavigate(),
    [search, setSearch] = useState(""),
    [creating, setCreating] = useState(false);
  const selected = reports.data?.find((r) => r.id === relatorio),
    detail = useAdvisoryReport(selected?.id),
    entries = useAdvisoryEntries(selected?.id);
  const go = (id?: string) => navigate({ search: { relatorio: id } });
  if (reports.isPending)
    return <div className="p-6 text-muted-foreground">Carregando assessorias…</div>;
  if (reports.error)
    return (
      <div role="alert" className="p-6">
        Não foi possível carregar as assessorias.{" "}
        <Button variant="outline" onClick={() => reports.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  const list = (reports.data ?? []).filter((r) =>
    r.client_name.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")),
  );
  return (
    <main className="mx-auto min-w-0 max-w-[1500px] space-y-5 p-4 sm:p-6 lg:p-8">
      {selected ? (
        <>
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => go()}>
            <ArrowLeft className="h-4 w-4" />
            Voltar para assessorias
          </Button>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-primary">Assessoria ambiental</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">{selected.client_name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Relatório de retirada de resíduos · {selected.year}
              </p>
            </div>
            {hasPermission("clients") && (
              <Button variant="outline" asChild>
                <Link to="/clientes" search={{ cliente: selected.client_id }}>
                  <Building2 className="h-4 w-4" />
                  Cadastro do cliente
                </Link>
              </Button>
            )}
          </header>
          {detail.error || entries.error ? (
            <div role="alert" className="rounded-xl border border-destructive/30 p-5">
              Não foi possível carregar o relatório.{" "}
              <Button
                variant="outline"
                onClick={() => {
                  detail.refetch();
                  entries.refetch();
                }}
              >
                Tentar novamente
              </Button>
            </div>
          ) : detail.data && entries.data ? (
            <ReportPanel
              key={selected.id}
              filter={filter}
              onFilter={(next) => navigate({ search: { relatorio: selected.id, ...next } })}
              item={selected}
              report={detail.data}
              entries={entries.data}
            />
          ) : (
            <p className="text-muted-foreground">Carregando lançamentos…</p>
          )}
        </>
      ) : (
        <>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Assessoria</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Controle de resíduos e relatórios organizados por cliente.
              </p>
            </div>
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              Nova assessoria
            </Button>
          </header>
          {relatorio && (
            <p className="text-sm text-muted-foreground">
              Relatório indisponível no filtro de dados selecionado.
            </p>
          )}
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Buscar cliente de assessoria"
              placeholder="Buscar cliente"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="overflow-hidden rounded-xl border bg-card">
            {list.length ? (
              list.map((r) => (
                <button
                  key={r.id}
                  onClick={() => go(r.id)}
                  className="flex w-full items-center gap-4 border-b p-4 text-left transition-colors last:border-0 hover:bg-muted/40 sm:p-5"
                >
                  <span className="rounded-xl bg-primary/10 p-3 text-primary">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-base font-semibold">{r.client_name}</strong>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {r.year} · {r.entry_count} lançamentos · {r.months_count} meses com registros
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
                </button>
              ))
            ) : (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhuma assessoria para este filtro.
              </p>
            )}
          </div>
        </>
      )}
      {creating && (
        <NewReport
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            go(id);
          }}
        />
      )}
    </main>
  );
}
function NewReport({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [customer, setCustomer] = useState(""),
    [year, setYear] = useState(() => new Date().getFullYear()),
    qc = useQueryClient(),
    mode = useDataSource()?.mode ?? "real";
  const { user } = useAuth();
  const customers = useQuery({
    queryKey: ["advisory-customers", user?.id],
    enabled: !!user,
    queryFn: () => advisoryRpc<{ id: string; name: string }[]>("advisory_customers"),
  });
  const save = useMutation({
    mutationFn: () =>
      advisoryRpc<string>("create_advisory_report", { customer, report_year: year }),
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["advisory-reports"] });
      onCreated(id);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova assessoria</DialogTitle>
          <DialogDescription>
            Selecione o cliente já cadastrado e o ano do relatório.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label className="grid gap-1.5 text-sm">
            Cliente
            <select
              aria-label="Cliente da assessoria"
              required
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              className="h-10 rounded-md border bg-background px-3"
            >
              <option value="">Selecione o cliente</option>
              {customers.data
                ?.filter((c) => matchesCustomerMode(c.name, mode))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          {customers.error && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar os clientes.
            </p>
          )}
          <label className="grid gap-1.5 text-sm">
            Ano
            <Input
              type="number"
              required
              min={2000}
              max={2100}
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancelar
            </Button>
            <Button disabled={save.isPending || customers.isPending || !!customers.error}>
              {save.isPending ? "Abrindo…" : "Abrir assessoria"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function ReportPanel({
  item,
  report,
  entries,
  filter: rawFilter,
  onFilter,
}: {
  item: ReportListItem;
  report: AdvisoryReport;
  entries: AdvisoryEntry[];
  filter: EntryFilter;
  onFilter: (next: EntryFilter) => void;
}) {
  const [tab, setTab] = useState<"entries" | "summary" | "original" | "reports">("entries"),
    [search, setSearch] = useState(""),
    [editor, setEditor] = useState<AdvisoryEntry | "new" | null>(null),
    [deleted, setDeleted] = useState(false),
    qc = useQueryClient();
  // Filtros vindos do painel (resíduo, destino, CADRI, alerta) valem para o ano
  // inteiro; o mês só restringe quando também foi escolhido.
  const filter = validEntryFilter(rawFilter, report, entries);
  const today = new Date().toLocaleDateString("sv-SE"),
    crossFilter = !!(filter.residuo || filter.destino || filter.cadri || filter.alerta),
    month = filter.mes ?? (crossFilter ? 0 : 12),
    matching = (e: AdvisoryEntry) =>
      !crossFilter || matchesEntryFilter(e, report, { ...filter, mes: undefined }, today);
  // Vindo de um toque no painel, a tela já abre na lista filtrada.
  const arrivedFiltered = useRef(crossFilter || !!filter.mes);
  useEffect(() => {
    if (!arrivedFiltered.current) return;
    // A restauração de rolagem do roteador volta ao topo logo após a troca de
    // tela; a rolagem até a lista acontece depois dela.
    const timer = window.setTimeout(
      () => document.getElementById("lancamentos")?.scrollIntoView({ block: "start" }),
      150,
    );
    return () => window.clearTimeout(timer);
  }, []);
  const active = entries.filter((e) => !e.deleted_at),
    months = new Set(active.map((e) => e.month)),
    inMonth = entries.filter(
      (e) =>
        (!month || e.month === month) && !!e.deleted_at === deleted && (deleted || matching(e)),
    ),
    shown = inMonth.filter((e) =>
      Object.values(e.fields)
        .join(" ")
        .toLocaleLowerCase("pt-BR")
        .includes(search.toLocaleLowerCase("pt-BR")),
    );
  const remove = useMutation({
    mutationFn: ({ entry, deleted }: { entry: AdvisoryEntry; deleted: boolean }) =>
      advisoryRpc("set_advisory_entry_deleted", {
        target: entry.id,
        expected_revision: entry.revision,
        deleted,
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["advisory-entries"] }),
        qc.invalidateQueries({ queryKey: ["advisory-reports"] }),
      ]);
      toast.success("Lançamentos atualizados.");
    },
    onError: (e) => toast.error(e.message),
  });
  const groups = summarizeEntries(entries, report.catalog);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Lançamentos no ano", active.length],
          ["Meses com registros", `${months.size} / 12`],
          ["Resíduos no controle", report.catalog.length],
          ["Dezembro", active.filter((e) => e.month === 12).length],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div
        role="tablist"
        aria-label="Relatório de assessoria"
        className="flex flex-wrap gap-1 border-b pb-2"
      >
        {(
          [
            ["entries", "Lançamentos"],
            ["summary", "Resumo dos lançamentos"],
            ["reports", "Gerar relatórios"],
            ["original", "Planilha original"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            role="tab"
            aria-selected={tab === key}
            variant={tab === key ? "default" : "ghost"}
            onClick={() => setTab(key)}
            size="sm"
          >
            {key === "original" && <FileSpreadsheet className="h-4 w-4" />}
            {label}
          </Button>
        ))}
      </div>
      {tab === "entries" && (
        <section
          id="lancamentos"
          className="scroll-mt-16 space-y-4"
          aria-label="Lançamentos mensais"
        >
          <MonthBar
            month={month}
            counts={MONTHS.map(
              (_, i) => active.filter((e) => e.month === i + 1 && matching(e)).length,
            )}
            onChange={(m) => {
              onFilter({ ...filter, mes: m });
              setDeleted(false);
              setSearch("");
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-48 flex-1">
              <Input
                aria-label="Buscar lançamento"
                placeholder="Buscar por resíduo, MTR ou destino"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button onClick={() => setEditor("new")}>
              <Plus className="h-4 w-4" />
              Adicionar retirada
            </Button>
          </div>
          {crossFilter && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-accent/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Filtrando por</span>
              <strong className="min-w-0 flex-1 font-semibold">
                {describeFilter(filter, report)}
              </strong>
              <Button
                size="sm"
                variant="ghost"
                className="h-9"
                onClick={() => onFilter({})}
                aria-label="Limpar filtro"
              >
                <X className="h-4 w-4" />
                Limpar
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              {month ? MONTHS[month - 1] : "Todos os meses"} de {report.year}{" "}
              <span className="font-normal text-muted-foreground">({shown.length})</span>
            </h2>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={deleted}
              onClick={() => setDeleted(!deleted)}
            >
              {deleted
                ? "Voltar aos lançamentos"
                : `Excluídos (${entries.filter((e) => (!month || e.month === month) && e.deleted_at).length})`}
            </Button>
          </div>
          {!shown.length ? (
            <div className="rounded-xl border border-dashed bg-card px-5 py-10 text-center">
              <ClipboardList className="mx-auto mb-3 h-8 w-8 text-primary/60" />
              <h3 className="font-medium">
                {deleted
                  ? "Nenhum lançamento excluído"
                  : search
                    ? "Nenhum resultado para a busca"
                    : `${MONTHS[month - 1]} está pronto para preencher`}
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                {deleted
                  ? "Os lançamentos removidos podem ser restaurados aqui."
                  : "Registre data, CADRI, MTR, certificado, resíduo, destino, peso e controle anual."}
              </p>
              {!deleted && !search && (
                <Button variant="outline" className="mt-4" onClick={() => setEditor("new")}>
                  <Plus className="h-4 w-4" />
                  Adicionar primeira retirada
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="hidden overflow-auto rounded-xl border bg-card md:block">
                <table className="w-full min-w-[1650px] text-sm">
                  <thead className="bg-primary/5">
                    <tr>
                      {FIELD_KEYS.map((k) => (
                        <th
                          key={k}
                          className="px-3 py-3 text-left text-xs font-semibold text-primary"
                        >
                          {FIELD_LABELS[k]}
                        </th>
                      ))}
                      <th className="sticky right-0 bg-muted px-3 py-3 text-xs">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((e) => (
                      <tr key={e.id} className="border-t align-top hover:bg-muted/30">
                        {FIELD_KEYS.map((k) => (
                          <td
                            key={k}
                            className={`max-w-60 whitespace-pre-wrap break-words px-3 py-3 ${["weight", "annual_total", "annual_limit", "balance"].includes(k) ? "text-right tabular-nums" : ""}`}
                          >
                            {k === "mtr" ? displayCode(e.fields[k]) : displayCell(e.fields[k])}
                          </td>
                        ))}
                        <td className="sticky right-0 border-l bg-card px-2 py-2">
                          {deleted ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={remove.isPending}
                              onClick={() => remove.mutate({ entry: e, deleted: false })}
                            >
                              <Undo2 className="h-4 w-4" />
                              Restaurar
                            </Button>
                          ) : (
                            <div className="flex">
                              <Button size="sm" variant="outline" onClick={() => setEditor(e)}>
                                Editar
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Excluir ${e.fields.residue}`}
                                disabled={remove.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "Mover este lançamento para Excluídos? O original e o histórico serão preservados.",
                                    )
                                  )
                                    remove.mutate({ entry: e, deleted: true });
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 md:hidden">
                {shown.map((e) => (
                  <article key={e.id} className="rounded-xl border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{e.fields.residue}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {displayCell(e.fields.date)} · {displayCell(e.fields.destination)}
                        </p>
                      </div>
                      <span className="whitespace-nowrap text-sm font-semibold">
                        {displayCell(e.fields.weight)} {e.fields.unit}
                      </span>
                    </div>
                    <p className="mt-3 break-words text-xs">MTR: {displayCode(e.fields.mtr)}</p>
                    <div className="mt-3 flex justify-end gap-2">
                      {deleted ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate({ entry: e, deleted: false })}
                        >
                          Restaurar
                        </Button>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={remove.isPending}
                            onClick={() => {
                              if (window.confirm("Mover este lançamento para Excluídos?"))
                                remove.mutate({ entry: e, deleted: true });
                            }}
                          >
                            Excluir
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setEditor(e)}>
                            Ver / editar
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      {tab === "reports" && (
        <DerivedReports report={report} clientName={item.client_name} entries={entries} />
      )}
      {tab === "summary" && (
        <section className="space-y-3">
          <div>
            <h2 className="font-semibold">Resumo mensal e total do ano</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Soma dos pesos lançados, separada por resíduo, CADRI e unidade. Os resumos recebidos
              no Excel permanecem na aba Planilha original.
            </p>
          </div>
          <div className="overflow-auto rounded-xl border bg-card">
            <table className="w-full min-w-[1350px] text-sm">
              <thead className="bg-primary/5">
                <tr>
                  {[
                    "Resíduo",
                    "CADRI",
                    "Destino",
                    ...MONTHS.map((m) => m.slice(0, 3)),
                    "Unidade",
                    "Total",
                  ].map((h, i) => (
                    <th key={i} className="px-3 py-3 text-left text-xs text-primary">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.key} className="border-t">
                    <td className="min-w-44 px-3 py-3 font-medium">{g.residue}</td>
                    <td className="px-3 py-3">{g.cadri}</td>
                    <td className="px-3 py-3">{g.destination}</td>
                    {g.months.map((n, i) => (
                      <td key={i} className="px-3 py-3 text-right tabular-nums">
                        {displayCell(n)}
                      </td>
                    ))}
                    <td className="px-3 py-3">{g.unit}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                      {displayCell(g.total)}
                    </td>
                  </tr>
                ))}
                {!groups.length && (
                  <tr>
                    <td colSpan={17} className="p-6 text-center text-muted-foreground">
                      O resumo será preenchido conforme os lançamentos forem salvos.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {tab === "original" && <WorkbookSource report={report} />}
      {editor && (
        <EntryEditor
          report={report}
          clientName={item.client_name}
          month={month}
          entry={editor === "new" ? undefined : editor}
          entries={entries}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
}
// Barra de meses no lugar do seletor nativo: mostra o ano inteiro de uma vez,
// com a quantidade de retiradas de cada mês, no mesmo estilo das abas da planilha.
function MonthBar({
  month,
  counts,
  onChange,
}: {
  month: number;
  counts: number[];
  onChange: (month: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = ref.current,
      tab = bar?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!bar || !tab) return;
    const left = tab.offsetLeft - bar.offsetLeft,
      right = left + tab.offsetWidth;
    if (left < bar.scrollLeft) bar.scrollLeft = left - 8;
    else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth + 8;
  }, [month]);
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const next = step
      ? ((month - 1 + step + 12) % 12) + 1
      : event.key === "Home"
        ? 1
        : event.key === "End"
          ? 12
          : 0;
    if (!next) return;
    event.preventDefault();
    onChange(next);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next - 1]?.focus();
  }
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label="Mês do relatório"
      onKeyDown={onKey}
      className="scrollbar-thin flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
    >
      {MONTHS.map((name, i) => {
        const active = month === i + 1,
          count = counts[i];
        return (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={`${name}: ${count} ${count === 1 ? "lançamento" : "lançamentos"}`}
            tabIndex={active || (!month && i === 0) ? 0 : -1}
            onClick={() => onChange(i + 1)}
            className={`flex h-9 min-w-[4.25rem] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              active
                ? "bg-primary font-medium text-primary-foreground shadow-sm"
                : count
                  ? "text-foreground/80 hover:bg-muted hover:text-foreground"
                  : "text-muted-foreground/70 hover:bg-muted"
            }`}
          >
            {name.slice(0, 3)}
            <span
              className={`rounded-full px-1.5 text-[11px] leading-5 tabular-nums ${
                active
                  ? "bg-primary-foreground/20"
                  : count
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground/60"
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const ALERT_LABEL: Record<AlertKind, string> = {
  "cadri-vencido": "CADRI vencido",
  "cadri-vencendo": "CADRI vencendo",
  limite: "limite anual acima de 80%",
};
function describeFilter(filter: EntryFilter, report: AdvisoryReport) {
  const residue = filter.residuo
    ? String(report.catalog.find((c) => c.id === filter.residuo)?.residue ?? filter.residuo)
    : null;
  return [
    residue,
    filter.destino && `destino ${filter.destino}`,
    filter.cadri && `CADRI ${filter.cadri}`,
    filter.alerta && ALERT_LABEL[filter.alerta],
  ]
    .filter(Boolean)
    .join(" · ");
}
