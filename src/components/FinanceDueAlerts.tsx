import { AlertCircle, CalendarClock, Clock3 } from "lucide-react";
import { dueAlertLabels, type DueAlertFocus, type DueAlertSummary } from "@/lib/finance-alerts";

export function FinanceDueAlerts({
  summary,
  onSelect,
  loading,
  error,
  kind,
}: {
  summary: DueAlertSummary;
  onSelect: (focus: DueAlertFocus) => void;
  loading?: boolean;
  error?: unknown;
  kind: "payable" | "receivable";
}) {
  const icons = { overdue: AlertCircle, today: Clock3, upcoming: CalendarClock };
  const colors = {
    overdue:
      "border-red-200 bg-red-50/60 text-red-800 dark:border-red-900 dark:bg-red-950/25 dark:text-red-300",
    today:
      "border-amber-200 bg-amber-50/60 text-amber-900 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-300",
    upcoming:
      "border-blue-200 bg-blue-50/60 text-blue-900 dark:border-blue-900 dark:bg-blue-950/25 dark:text-blue-300",
  };
  return (
    <section
      aria-label={`Avisos de contas a ${kind === "payable" ? "pagar" : "receber"}`}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-semibold">Atenção aos vencimentos</h2>
        <p className="text-xs text-muted-foreground">Contas em aberto de todos os períodos</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(Object.keys(dueAlertLabels) as DueAlertFocus[]).map((key) => {
          const Icon = icons[key];
          return (
            <button
              key={key}
              type="button"
              disabled={!!error || loading || !summary[key].count}
              className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition enabled:hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${colors[key]}`}
              onClick={() => onSelect(key)}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium">{dueAlertLabels[key]}</span>
                <span className="block text-sm font-semibold">
                  {error
                    ? "Indisponível"
                    : loading
                      ? "Carregando…"
                      : `${summary[key].count} conta(s) · ${(summary[key].cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {!!error && (
        <p role="alert" className="text-xs text-destructive">
          Não foi possível conferir todos os vencimentos. Tente atualizar a página.
        </p>
      )}
    </section>
  );
}
