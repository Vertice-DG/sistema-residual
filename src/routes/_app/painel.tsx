import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Gauge,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationTrace } from "@/components/NotificationTrace";
import { useAuth } from "@/hooks/use-auth";
import { useAdvisoryDashboard, useAdvisoryReports } from "@/hooks/use-advisory";
import { DOCUMENTS_PATH } from "@/lib/app-mode";
import { usePayableAlerts } from "@/hooks/use-payable-alerts";
import { useContractReceipts } from "@/hooks/use-contract-receipts";
import {
  receiptDueRow,
  receivablesByClient,
  summarizeDueAlerts,
  type DueAlertFocus,
} from "@/lib/finance-alerts";
import { MONTHS } from "@/lib/advisory";
import { useQuery } from "@tanstack/react-query";
import { table } from "@/lib/company";
import { displayStatus, shortDate, useProposals } from "@/lib/proposals";
import { filterCustomerMode, matchesCustomerMode } from "@/lib/test-customers";
import { todaySaoPaulo } from "@/components/contracts/contract-status";
import { summarizeCommercial, type CommercialContract } from "@/lib/commercial-summary";
import {
  buildDashboard,
  LIMIT_WARNING,
  type AlertKind,
  type DashboardAlert,
  type EntryFilter,
} from "@/lib/advisory-dashboard";

// O painel mostra só a operação real: clientes fictícios de teste nunca entram,
// qualquer que seja o modo escolhido no topo.
const DASHBOARD_MODE = "real" as const;

export const Route = createFileRoute("/_app/painel")({
  validateSearch: (search: Record<string, unknown>) => ({
    cliente: typeof search.cliente === "string" ? search.cliente : undefined,
  }),
  component: Painel,
});

const tons = (n: number) =>
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: n >= 100 ? 0 : n >= 10 ? 1 : 2 }).format(
    n,
  );
const amount = (n: number) =>
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(n);
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
};
const ALERT_STYLE: Record<AlertKind, { icon: LucideIcon; tone: string; title: string }> = {
  "cadri-vencido": {
    icon: AlertTriangle,
    tone: "text-destructive bg-destructive/10",
    title: "CADRI vencido",
  },
  "cadri-vencendo": {
    icon: CalendarClock,
    tone: "text-warning bg-warning/15",
    title: "CADRI vencendo",
  },
  limite: { icon: Gauge, tone: "text-warning bg-warning/15", title: "Limite anual" },
};
const alertFilter = (alert: DashboardAlert): EntryFilter =>
  alert.kind === "limite"
    ? { alerta: "limite", residuo: alert.catalogKeys[0] }
    : { alerta: alert.kind, cadri: alert.cadri };

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h2>
        {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

// Linha tocável padrão do painel: alvo grande, seta à direita, leva à informação.
function RowLink({
  reportId,
  filter,
  children,
  label,
}: {
  reportId: string;
  filter: EntryFilter;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <Link
      to="/assessoria"
      search={{ relatorio: reportId, ...filter }}
      aria-label={label}
      className="group flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 active:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {children}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function Painel() {
  const { profile, user, hasPermission, isClient, loading } = useAuth();
  const showFinance = !!user && !isClient && hasPermission("finance");
  const showCommercial = !!user && !isClient && hasPermission("proposals");
  const [allLimits, setAllLimits] = useState(false);
  const { cliente } = Route.useSearch();
  const navigate = Route.useNavigate();
  const reports = useAdvisoryReports(DASHBOARD_MODE);
  const data = useAdvisoryDashboard(reports.data ?? []);
  const clients = data.latest;
  const selected = clients.length === 1 ? clients[0] : clients.find((c) => c.client_id === cliente);
  const inputs = selected ? data.inputs.filter((i) => i.report.id === selected.id) : data.inputs;
  const today = new Date().toLocaleDateString("sv-SE");
  const dash = useMemo(() => buildDashboard(inputs, today), [inputs, today]);

  if (loading) return <p className="p-6 text-sm text-muted-foreground">Carregando…</p>;
  if (isClient || !hasPermission("advisory")) return <Navigate to={DOCUMENTS_PATH} replace />;

  const firstName = (profile?.full_name ?? "").trim().split(/\s+/)[0];
  const year = selected?.year ?? Math.max(new Date().getFullYear(), ...clients.map((c) => c.year));
  const single = selected?.id;
  const maxMonth = Math.max(...dash.months.map((m) => m.tons), 0);
  const maxDestination = Math.max(...dash.destinations.map((d) => d.count), 0);
  const pending = reports.isPending || data.isPending;
  const error = reports.error ?? data.error;

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 pb-16 pt-5 sm:px-6 lg:px-8 lg:pt-8">
      <header className="space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {greeting()}
            {firstName && `, ${firstName}`}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Assessoria ambiental · {selected ? `${selected.client_name} · ` : ""}
            {year}
          </p>
        </div>
        {clients.length > 1 && (
          <div
            role="tablist"
            aria-label="Cliente"
            className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
          >
            {[
              { id: undefined, name: "Todos" },
              ...clients.map((c) => ({ id: c.client_id, name: c.client_name })),
            ].map((c) => {
              const active = (cliente ?? undefined) === c.id || (!selected && !c.id);
              return (
                <button
                  key={c.id ?? "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => navigate({ search: { cliente: c.id } })}
                  className={`h-10 shrink-0 rounded-full border px-4 text-sm transition-colors ${
                    active
                      ? "border-primary bg-primary font-medium text-primary-foreground"
                      : "bg-card hover:bg-muted"
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {error ? (
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-5 text-sm">
          <p>Não foi possível carregar o painel.</p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => {
              reports.refetch();
              data.refetch();
            }}
          >
            Tentar novamente
          </Button>
        </div>
      ) : pending ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando painel">
          {[96, 132, 180].map((h) => (
            <div key={h} className="animate-pulse rounded-2xl bg-muted" style={{ height: h }} />
          ))}
        </div>
      ) : !clients.length ? (
        <div className="space-y-6">
          {showCommercial && <CommercialBlock userId={user!.id} />}
          {showFinance && <FinanceBlocks userId={user!.id} />}
          <div className="rounded-2xl border border-dashed bg-card px-5 py-10 text-center">
            <p className="font-medium">Nenhuma assessoria cadastrada</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Abra uma assessoria para acompanhar CADRIs, limites e retiradas por aqui.
            </p>
            <Button asChild className="mt-4">
              <Link to="/assessoria" search={{ relatorio: undefined }}>
                Ir para Assessoria
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <div className="space-y-6">
            <Section
              title="Precisa de atenção"
              aside={dash.alerts.length ? `${dash.alerts.length}` : undefined}
            >
              <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                {dash.alerts.length ? (
                  dash.alerts.map((alert) => {
                    const style = ALERT_STYLE[alert.kind];
                    const Icon = style.icon;
                    return (
                      <RowLink
                        key={`${alert.reportId}:${alert.kind}:${alert.cadri ?? alert.catalogKeys[0]}`}
                        reportId={alert.reportId}
                        filter={alertFilter(alert)}
                        label={`${style.title}: ${alert.label}. ${alert.detail}`}
                      >
                        <span
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${style.tone}`}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">
                            {style.title}
                            {alert.kind !== "limite" && ` · ${alert.label.replace("CADRI ", "")}`}
                            {alert.kind === "limite" && ` · ${alert.label}`}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                            {!selected && `${alert.clientName} · `}
                            {alert.detail}
                          </span>
                        </span>
                      </RowLink>
                    );
                  })
                ) : (
                  <div className="flex items-center gap-3 px-4 py-4 text-sm">
                    <CheckCircle2 className="h-5 w-5 text-success" />
                    Tudo em dia: nenhum CADRI vencendo e nenhum limite acima de {LIMIT_WARNING}%.
                  </div>
                )}
              </div>
            </Section>

            {showCommercial && <CommercialBlock userId={user!.id} />}
            {showFinance && <FinanceBlocks userId={user!.id} />}

            <Section title={`Destinado em ${year}`}>
              <div className="rounded-2xl border bg-card p-4">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-bold tracking-tight tabular-nums">
                    {tons(dash.totalTons)}
                  </span>
                  <span className="text-base font-medium text-muted-foreground">toneladas</span>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {dash.entryCount} {dash.entryCount === 1 ? "retirada" : "retiradas"} ·{" "}
                  {dash.monthsWithEntries} {dash.monthsWithEntries === 1 ? "mês" : "meses"} com
                  registro
                </p>
                {dash.excludedCount > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {dash.excludedCount} {dash.excludedCount === 1 ? "lançamento" : "lançamentos"}{" "}
                    sem unidade em kg ou ton {dash.excludedCount === 1 ? "ficou" : "ficaram"} fora
                    da soma.
                  </p>
                )}
                <div className="mt-5">
                  <div
                    className="flex h-28 items-end gap-1"
                    role="list"
                    aria-label="Toneladas por mês"
                  >
                    {dash.months.map((m) => {
                      const height = maxMonth
                        ? Math.max((m.tons / maxMonth) * 100, m.count ? 6 : 0)
                        : 0;
                      const name = MONTHS[m.month - 1];
                      const bar = (
                        <>
                          <span
                            className={`w-full rounded-t-md transition-colors ${
                              m.count ? "bg-primary/80 group-hover:bg-primary" : "bg-muted"
                            }`}
                            style={{ height: `${height || 3}%` }}
                          />
                        </>
                      );
                      const label = `${name}: ${amount(m.tons)} t em ${m.count} ${m.count === 1 ? "retirada" : "retiradas"}`;
                      return single && m.count ? (
                        <Link
                          key={m.month}
                          role="listitem"
                          to="/assessoria"
                          search={{ relatorio: single, mes: m.month }}
                          aria-label={label}
                          title={label}
                          className="group flex h-full flex-1 items-end rounded-t-md focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          {bar}
                        </Link>
                      ) : (
                        <span
                          key={m.month}
                          role="listitem"
                          aria-label={label}
                          title={label}
                          className="flex h-full flex-1 items-end"
                        >
                          {bar}
                        </span>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex gap-1">
                    {dash.months.map((m) => (
                      <span
                        key={m.month}
                        className="flex-1 text-center text-[10px] font-medium text-muted-foreground"
                      >
                        {MONTHS[m.month - 1][0]}
                      </span>
                    ))}
                  </div>
                  {!single && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Escolha um cliente para abrir os lançamentos do mês.
                    </p>
                  )}
                </div>
              </div>
            </Section>
          </div>

          <div className="space-y-6">
            <Section
              title="Limite do CADRI por resíduo"
              aside={dash.limits.length ? `${dash.limits.length}` : undefined}
            >
              <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                {dash.limits.length ? (
                  dash.limits
                    .filter((l) => allLimits || l.used > 0)
                    .map((l) => {
                      const over = l.percent >= LIMIT_WARNING;
                      return (
                        <RowLink
                          key={`${l.reportId}:${l.catalogKey}`}
                          reportId={l.reportId}
                          filter={{ residuo: l.catalogKey }}
                          label={`${l.residue}: ${amount(l.used)} de ${amount(l.limit)} ${l.unit}, ${amount(l.percent)}% do limite`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="truncate text-sm font-medium">{l.residue}</span>
                              <span
                                className={`shrink-0 text-sm font-semibold tabular-nums ${over ? "text-warning" : ""}`}
                              >
                                {Math.round(l.percent)}%
                              </span>
                            </span>
                            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted">
                              <span
                                className={`block h-full rounded-full ${over ? "bg-warning" : "bg-primary"}`}
                                style={{ width: `${Math.min(l.percent, 100)}%` }}
                              />
                            </span>
                            <span className="mt-1.5 block text-xs tabular-nums text-muted-foreground">
                              {!selected && `${l.clientName} · `}
                              {amount(l.used)} de {amount(l.limit)} {l.unit}
                              {l.cadri && ` · CADRI ${l.cadri}`}
                            </span>
                          </span>
                        </RowLink>
                      );
                    })
                ) : (
                  <p className="px-4 py-4 text-sm text-muted-foreground">
                    Nenhum resíduo com limite anual cadastrado.
                  </p>
                )}
                {dash.limits.some((l) => l.used === 0) && (
                  <button
                    type="button"
                    onClick={() => setAllLimits((v) => !v)}
                    className="flex min-h-12 w-full items-center justify-center px-4 text-sm font-medium text-primary hover:bg-accent/40"
                  >
                    {allLimits
                      ? "Mostrar só os que têm retiradas"
                      : `Ver também ${dash.limits.filter((l) => l.used === 0).length} sem retiradas no ano`}
                  </button>
                )}
              </div>
            </Section>

            <Section title="Retiradas por destino">
              <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                {dash.destinations.length ? (
                  dash.destinations.map((d) => {
                    const content = (
                      <>
                        <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-sm font-medium">{d.label}</span>
                            <span className="shrink-0 text-sm tabular-nums">
                              <strong className="font-semibold">{d.count}</strong>
                              <span className="text-muted-foreground"> · {tons(d.tons)} t</span>
                            </span>
                          </span>
                          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
                            <span
                              className="block h-full rounded-full bg-primary/60"
                              style={{
                                width: `${maxDestination ? (d.count / maxDestination) * 100 : 0}%`,
                              }}
                            />
                          </span>
                        </span>
                      </>
                    );
                    return single ? (
                      <RowLink
                        key={d.key}
                        reportId={single}
                        filter={{ destino: d.label }}
                        label={`${d.label}: ${d.count} retiradas, ${tons(d.tons)} toneladas`}
                      >
                        {content}
                      </RowLink>
                    ) : (
                      <div key={d.key} className="flex min-h-14 items-center gap-3 px-4 py-3">
                        {content}
                      </div>
                    );
                  })
                ) : (
                  <p className="px-4 py-4 text-sm text-muted-foreground">
                    Nenhuma retirada lançada ainda.
                  </p>
                )}
              </div>
            </Section>
          </div>
        </div>
      )}
      {/* Temporário: ajuda a descobrir por que o toque na notificação não abre a aba certa. */}
      <NotificationTrace />
    </main>
  );
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const DUE_ROWS: [DueAlertFocus, string][] = [
  ["overdue", "Vencidas"],
  ["today", "Vencem hoje"],
  ["upcoming", "Próximos 7 dias"],
];

// Financeiro no painel: as mesmas fontes do sino, então os números batem.
function FinanceBlocks({ userId }: { userId: string }) {
  const payables = usePayableAlerts();
  const receipts = useContractReceipts(userId, DASHBOARD_MODE);
  const today = payables.today;
  const receivable = summarizeDueAlerts(receipts.rows.map(receiptDueRow), today);
  const debtors = receivablesByClient(receipts.rows, today);
  const [allDebtors, setAllDebtors] = useState(false);
  const owed = debtors.reduce((sum, d) => sum + d.cents, 0);
  const loading = payables.isLoading || receipts.isLoading;

  const dueRow = (
    to: "/contas-a-pagar" | "/financeiro-propostas",
    status: DueAlertFocus,
    label: string,
    item: { count: number; cents: number },
  ) => {
    const tone =
      item.count && status === "overdue"
        ? "text-destructive"
        : item.count && status === "today"
          ? "text-warning"
          : "";
    return (
      <Link
        key={status}
        to={to}
        search={{ status }}
        aria-label={`${label}: ${item.count}, ${money(item.cents)}`}
        className="group flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 active:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span
          className={`min-w-0 flex-1 text-sm ${item.count ? "font-medium" : "text-muted-foreground"}`}
        >
          {label}
        </span>
        <span className="shrink-0 text-right text-sm tabular-nums">
          <span className={`font-semibold ${tone}`}>{item.count ? money(item.cents) : "—"}</span>
          {item.count > 0 && (
            <span className="block text-xs text-muted-foreground">
              {item.count} {item.count === 1 ? "conta" : "contas"}
            </span>
          )}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>
    );
  };

  const failed = (error: unknown) =>
    error ? (
      <p role="alert" className="px-4 py-4 text-sm text-destructive">
        Não foi possível carregar.
      </p>
    ) : null;

  return (
    <>
      <Section title="A pagar">
        <div className="divide-y overflow-hidden rounded-2xl border bg-card">
          {failed(payables.error) ??
            (loading ? (
              <div className="h-40 animate-pulse bg-muted/50" aria-busy="true" />
            ) : (
              DUE_ROWS.map(([status, label]) =>
                dueRow("/contas-a-pagar", status, label, payables.summary[status]),
              )
            ))}
        </div>
      </Section>

      <Section title="Quem está me devendo" aside={owed ? `${money(owed)} em atraso` : undefined}>
        <div className="divide-y overflow-hidden rounded-2xl border bg-card">
          {failed(receipts.error) ??
            (loading ? (
              <div className="h-40 animate-pulse bg-muted/50" aria-busy="true" />
            ) : (
              <>
                {debtors.length ? (
                  (allDebtors ? debtors : debtors.slice(0, 5)).map((d) => (
                    <Link
                      key={d.client}
                      to="/financeiro-propostas"
                      search={{ status: "overdue", cliente: d.client }}
                      aria-label={`${d.client}: ${d.count} em atraso, ${money(d.cents)}`}
                      className="group flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 active:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{d.client}</span>
                        <span className="block text-xs text-muted-foreground">
                          {d.count} {d.count === 1 ? "parcela em atraso" : "parcelas em atraso"}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-destructive">
                        {money(d.cents)}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  ))
                ) : (
                  <div className="flex items-center gap-3 px-4 py-4 text-sm">
                    <CheckCircle2 className="h-5 w-5 text-success" />
                    Ninguém em atraso.
                  </div>
                )}
                {debtors.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setAllDebtors((v) => !v)}
                    className="flex min-h-12 w-full items-center justify-center px-4 text-sm font-medium text-primary hover:bg-accent/40"
                  >
                    {allDebtors ? "Mostrar só os 5 maiores" : `Ver todos os ${debtors.length}`}
                  </button>
                )}
                {dueRow("/financeiro-propostas", "today", "Vencem hoje", receivable.today)}
                {dueRow(
                  "/financeiro-propostas",
                  "upcoming",
                  "Vencem nos próximos 7 dias",
                  receivable.upcoming,
                )}
              </>
            ))}
        </div>
      </Section>
    </>
  );
}

const ROW =
  "group flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 active:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

// Comercial no painel: propostas sem resposta e contratos fechados (as duas
// assinaturas) no mês corrente. Cada linha abre a tela já filtrada.
function CommercialBlock({ userId }: { userId: string }) {
  const mode = DASHBOARD_MODE;
  const proposals = useProposals();
  const contracts = useQuery({
    queryKey: ["contract-register", userId, mode, "painel"],
    refetchInterval: 60000,
    queryFn: async () => {
      const { data, error } = await filterCustomerMode(
        table("contract_register").select(
          "proposal_id,client_name,customer_signed_on,residual_signed_on",
        ),
        mode,
      );
      if (error) throw new Error(error.message);
      return data as CommercialContract[];
    },
  });
  const [allClosed, setAllClosed] = useState(false);
  const today = todaySaoPaulo();
  const summary = useMemo(
    () =>
      summarizeCommercial(
        (proposals.data ?? [])
          .filter((p) => matchesCustomerMode(p.client_name, mode))
          .map(displayStatus),
        contracts.data ?? [],
        today,
      ),
    [proposals.data, contracts.data, mode, today],
  );
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1]?.toLocaleLowerCase("pt-BR");
  const closed = summary.closedThisMonth;
  const loading = proposals.isLoading || contracts.isLoading;
  const error = proposals.error || contracts.error;

  return (
    <Section title="Comercial">
      <div className="divide-y overflow-hidden rounded-2xl border bg-card">
        {error ? (
          <p role="alert" className="px-4 py-4 text-sm text-destructive">
            Não foi possível carregar.
          </p>
        ) : loading ? (
          <div className="h-32 animate-pulse bg-muted/50" aria-busy="true" />
        ) : (
          <>
            <Link
              to="/propostas"
              search={{ situacao: "enviada" }}
              aria-label={`Propostas aguardando aprovação: ${summary.awaiting}`}
              className={ROW}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Propostas aguardando aprovação</span>
                <span className="block text-xs text-muted-foreground">
                  {summary.awaitingExpired
                    ? `${summary.awaitingExpired} com validade vencida`
                    : "Enviadas, sem resposta do cliente"}
                </span>
              </span>
              <span
                className={`shrink-0 text-2xl font-semibold tabular-nums ${summary.awaiting ? "text-sky-600 dark:text-sky-300" : "text-muted-foreground"}`}
              >
                {summary.awaiting}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/contratos"
              aria-label={`Contratos fechados em ${monthName}: ${closed.length}`}
              className={ROW}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Contratos fechados em {monthName}</span>
                <span className="block text-xs text-muted-foreground">
                  Assinados pelo cliente e pela Residual
                </span>
              </span>
              <span
                className={`shrink-0 text-2xl font-semibold tabular-nums ${closed.length ? "text-primary" : "text-muted-foreground"}`}
              >
                {closed.length}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
            {(allClosed ? closed : closed.slice(0, 5)).map((c) => (
              <Link
                key={c.proposalId}
                to="/contratos"
                search={{ busca: c.client }}
                aria-label={`${c.client}, contrato fechado em ${shortDate(c.closedOn)}`}
                className={`${ROW} min-h-12 pl-8`}
              >
                <span className="min-w-0 flex-1 truncate text-sm">{c.client}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {shortDate(c.closedOn)}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
            {closed.length > 5 && (
              <button
                type="button"
                onClick={() => setAllClosed((v) => !v)}
                className="flex min-h-12 w-full items-center justify-center px-4 text-sm font-medium text-primary hover:bg-accent/40"
              >
                {allClosed ? "Mostrar só os 5 mais recentes" : `Ver todos os ${closed.length}`}
              </button>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
