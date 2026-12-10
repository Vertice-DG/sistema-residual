import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, BellRing, ChevronRight } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { usePayableAlerts } from "@/hooks/use-payable-alerts";
import { useContractReceipts } from "@/hooks/use-contract-receipts";
import {
  dueAlertLabels,
  receiptDueRow,
  summarizeDueAlerts,
  type DueAlertFocus,
} from "@/lib/finance-alerts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { DataMode } from "@/lib/test-customers";
const REMIND_AFTER = 30 * 60 * 1000;

export function FinanceAlertsPopup() {
  const { user, isClient, hasPermission } = useAuth();
  const mode = useDataSource()?.mode ?? "real";
  if (!user || isClient || !hasPermission("finance")) return null;
  return <FinancialReminder key={`${user.id}:${mode}`} userId={user.id} mode={mode} />;
}
function FinancialReminder({ userId, mode }: { userId: string; mode: DataMode }) {
  const payable = usePayableAlerts(mode !== "test");
  const receipts = useContractReceipts(userId, mode);
  const receivable = summarizeDueAlerts(receipts.rows.map(receiptDueRow), payable.today);
  const sides = [
    { kind: "payable" as const, label: "A pagar", data: payable.summary, error: payable.error },
    { kind: "receivable" as const, label: "A receber", data: receivable, error: receipts.error },
  ];
  const total = sides.reduce(
    (sum, side) =>
      sum + (side.error ? 0 : Object.values(side.data).reduce((n, b) => n + b.count, 0)),
    0,
  );
  const loading = payable.isLoading || receipts.isLoading;
  const [open, setOpen] = useState(false);
  const dismissed = useRef(0);
  const key = `residual:finance-popup-dismissed:${userId}:${mode}`;
  const navigate = useNavigate();
  useEffect(() => {
    if (loading || !total) {
      setOpen(false);
      return;
    }
    const check = () => {
      if (document.hidden) return;
      let last = dismissed.current;
      try {
        last = Math.max(last, Number(localStorage.getItem(key)) || 0);
      } catch {
        /* Lembrete funciona também nesta sessão. */
      }
      setOpen(!last || Date.now() - last >= REMIND_AFTER);
    };
    check();
    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("storage", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("storage", check);
    };
  }, [loading, total, key]);
  const dismiss = () => {
    dismissed.current = Date.now();
    try {
      localStorage.setItem(key, String(dismissed.current));
    } catch {
      /* Apenas nesta sessão. */
    }
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : dismiss())}>
      <DialogContent className="sm:max-w-2xl">
        <div className="flex items-start gap-3 pr-7">
          <span className="rounded-xl bg-primary/10 p-3 text-primary">
            <BellRing className="h-5 w-5" />
          </span>
          <div className="space-y-2">
            <DialogTitle>Avisos do financeiro</DialogTitle>
            <DialogDescription>
              {total} conta(s) para acompanhar: vencidas, de hoje ou dos próximos 7 dias.
            </DialogDescription>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {sides.map((side) => (
            <section
              key={side.kind}
              aria-label={`Contas ${side.label.toLowerCase()}`}
              className="overflow-hidden rounded-xl border"
            >
              <h2 className="flex items-center gap-2 bg-muted/50 px-4 py-3 text-sm font-semibold">
                {side.kind === "payable" ? (
                  <ArrowUpRight className="h-4 w-4" />
                ) : (
                  <ArrowDownLeft className="h-4 w-4" />
                )}
                {side.label}
              </h2>
              {side.error ? (
                <p role="alert" className="p-4 text-sm text-destructive">
                  Não foi possível atualizar estes avisos.
                </p>
              ) : (
                <>
                  {(Object.keys(dueAlertLabels) as DueAlertFocus[])
                    .filter((bucket) => side.data[bucket].count > 0)
                    .map((bucket) => (
                      <button
                        key={bucket}
                        type="button"
                        aria-label={`${side.label} · ${dueAlertLabels[bucket]}`}
                        className="flex w-full items-center gap-3 border-t p-4 text-left hover:bg-muted/50 focus-visible:outline-offset-[-2px]"
                        onClick={() => {
                          dismiss();
                          void navigate({
                            to:
                              side.kind === "payable" ? "/contas-a-pagar" : "/financeiro-propostas",
                            search: { status: bucket },
                          });
                        }}
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${bucket === "overdue" ? "bg-red-500" : bucket === "today" ? "bg-amber-500" : "bg-blue-500"}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">
                            {dueAlertLabels[bucket]}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {side.data[bucket].count} conta(s) ·{" "}
                            {(side.data[bucket].cents / 100).toLocaleString("pt-BR", {
                              style: "currency",
                              currency: "BRL",
                            })}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  {!Object.values(side.data).some((b) => b.count) && (
                    <p className="p-4 text-sm text-muted-foreground">
                      Nenhuma pendência nesse intervalo.
                    </p>
                  )}
                </>
              )}
            </section>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <p className="max-w-sm text-xs text-muted-foreground">
            Toque em um aviso para conferir. Ao fechar, lembraremos novamente em 30 minutos enquanto
            houver pendências.
          </p>
          <Button onClick={dismiss}>Entendi</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
