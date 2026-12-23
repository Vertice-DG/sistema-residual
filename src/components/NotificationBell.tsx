import { useEffect, useState } from "react";
import { Bell, Check, Trash2, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { ASSIGNMENT_NOTIFICATION_TYPES, mergeNotifications } from "@/lib/task-notifications";
import { usePayableAlerts } from "@/hooks/use-payable-alerts";
import { useContractReceipts } from "@/hooks/use-contract-receipts";
import { useDataSource } from "@/hooks/use-data-source";
import {
  dueAlertLabels,
  receiptDueRow,
  summarizeDueAlerts,
  type DueAlertFocus,
  type DueAlertSummary,
} from "@/lib/finance-alerts";
import { PushNotificationToggle } from "@/components/PushNotificationToggle";
import { syncPush } from "@/lib/web-push";

interface Notification {
  id: string;
  user_id: string;
  task_id: string | null;
  type: string;
  title: string;
  body: string | null;
  is_read: boolean;
  created_at: string;
  metadata?: Record<string, unknown> | null;
}

type FinancialNotices = {
  payable: DueAlertSummary;
  receivable: DueAlertSummary;
  loading: boolean;
  payableError: boolean;
  receivableError: boolean;
};

export function NotificationBell() {
  const { user, isClient, hasPermission } = useAuth();
  if (!user) return null;
  return !isClient && hasPermission("finance") ? (
    <FinancialNotificationBell key={user.id} userId={user.id} />
  ) : (
    <NotificationList key={user.id} />
  );
}

function FinancialNotificationBell({ userId }: { userId: string }) {
  const mode = useDataSource()?.mode ?? "real";
  const payables = usePayableAlerts(mode !== "test");
  const receipts = useContractReceipts(userId, mode);
  return (
    <NotificationList
      finance={{
        payable: payables.summary,
        receivable: summarizeDueAlerts(receipts.rows.map(receiptDueRow), payables.today),
        loading: payables.isLoading || receipts.isLoading,
        payableError: !!payables.error,
        receivableError: !!receipts.error,
      }}
    />
  );
}

function NotificationList({ finance }: { finance?: FinancialNotices }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);

  const refreshAssignedWork = () => {
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["subtasks"] });
  };

  const load = async () => {
    if (!user) return;
    const notifications = () =>
      (supabase.from("notifications") as any)
        .select("*")
        .eq("user_id", user.id)
        .neq("type", "finance_due");
    const [{ data: recent }, { data: unreadAssignments }] = await Promise.all([
      notifications().order("created_at", { ascending: false }).limit(30),
      notifications()
        .eq("is_read", false)
        .in("type", ASSIGNMENT_NOTIFICATION_TYPES)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    setItems(
      mergeNotifications(
        (recent ?? []) as Notification[],
        (unreadAssignments ?? []) as Notification[],
      ),
    );
  };

  useEffect(() => {
    if (!user) return;
    let poll: number | null = null;
    const stopPolling = () => {
      if (poll !== null) window.clearInterval(poll);
      poll = null;
    };
    const startPolling = () => {
      stopPolling();
      // Navegadores reduzem timers em abas minimizadas. Não acumulamos novas
      // consultas nesse período; ao voltar, fazemos apenas uma atualização.
      if (document.hidden) return;
      poll = window.setInterval(() => void load(), 60_000);
    };
    const onVisibilityChange = () => {
      // Ao voltar para uma aba aberta, não disparamos uma consulta que força
      // toda a moldura do sistema a atualizar durante a rolagem. Alterações
      // novas continuam chegando em tempo real e pelo intervalo normal.
      startPolling();
    };
    void load();
    startPolling();
    // Mantém este aparelho ligado ao usuário atual para os avisos no celular.
    void syncPush(user.id).catch(() => {});
    document.addEventListener("visibilitychange", onVisibilityChange);
    const channel = supabase
      .channel(`notifications-${user.id}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        (payload: any) => {
          const type = payload.new?.type ?? payload.old?.type;
          if (type === "contract_signed")
            void qc.invalidateQueries({ queryKey: ["contract-register"] });
          if (
            type === "assignment" ||
            type === "subtask_assignment" ||
            type === "collaborator_assignment"
          )
            refreshAssignedWork();
          void load();
        },
      )
      .subscribe();
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopPolling();
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const unread = items.filter((n) => !n.is_read).length;
  const financeGroups = finance
    ? (["payable", "receivable"] as const).flatMap((kind) =>
        (Object.keys(dueAlertLabels) as DueAlertFocus[]).flatMap((status) => {
          const item = finance[kind][status];
          return item.count > 0 && !finance[`${kind}Error`] ? [{ kind, status, ...item }] : [];
        }),
      )
    : [];
  const financeCount = financeGroups.reduce((sum, item) => sum + item.count, 0);
  const badgeCount = unread + financeCount;

  const markRead = async (id: string) => {
    await (supabase.from("notifications") as any).update({ is_read: true }).eq("id", id);
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAllRead = async () => {
    if (!user) return;
    await (supabase.from("notifications") as any)
      .update({ is_read: true })
      .eq("user_id", user.id)
      .eq("is_read", false);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const remove = async (id: string) => {
    await (supabase.from("notifications") as any).delete().eq("id", id);
    setItems((prev) => prev.filter((n) => n.id !== id));
  };

  const openNotification = async (n: Notification) => {
    if (!n.is_read) await markRead(n.id);
    setOpen(false);
    if (n.type === "contract_signed") {
      await qc.invalidateQueries({ queryKey: ["contract-register"] });
      navigate({ to: "/contratos" });
      return;
    }
    if (n.type === "document_expiry") {
      navigate({ to: "/documentos" });
      return;
    }
    if (n.type === "equipment_maintenance") {
      const equipment = String(n.metadata?.equipment_id ?? "");
      const dumpster = String(n.metadata?.dumpster_id ?? "");
      const valid = (id: string) => /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
      navigate({ to: "/equipamentos", search: valid(equipment) ? { aba: "veiculos", manutencao: equipment } : valid(dumpster) ? { manutencao: dumpster } : {} });
      return;
    }
    if (n.type === "calculation_pending") {
      navigate({ to: "/memoria-de-calculo", search: { situacao: "pendentes" } });
      return;
    }
    if (n.type === "proposal_accepted") {
      const proposalId = String(n.metadata?.proposal_id ?? "");
      if (proposalId) navigate({ to: "/propostas/$proposalId", params: { proposalId } });
      else navigate({ to: "/propostas" });
      return;
    }
    if (n.task_id) {
      navigate({ to: "/tasks/list", search: { task: n.task_id, mine: true } as any });
    } else {
      navigate({ to: "/tasks/list", search: { mine: true } as any });
    }
  };

  if (!user) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="relative h-9 w-9"
          title="Notificações"
          aria-label="Notificações"
        >
          <Bell className="h-5 w-5" />
          {badgeCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notificações</p>
            <p className="text-xs text-muted-foreground">
              {unread} não lidas{financeCount > 0 ? ` · ${financeCount} avisos financeiros` : ""}
            </p>
          </div>
          <Button size="sm" variant="ghost" disabled={unread === 0} onClick={markAllRead}>
            <Check className="mr-1 h-3.5 w-3.5" />
            Marcar todas
          </Button>
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {finance && (
            <section aria-label="Avisos financeiros" className="border-b">
              <div className="px-4 pb-2 pt-3">
                <p className="text-xs font-semibold">Vencimentos do financeiro</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Atualizados automaticamente. Saem da lista após a baixa.
                </p>
              </div>
              {finance.loading && (
                <p className="px-4 pb-3 text-xs text-muted-foreground">Conferindo vencimentos…</p>
              )}
              {(finance.payableError || finance.receivableError) && (
                <p role="alert" className="px-4 pb-3 text-xs text-destructive">
                  Não foi possível atualizar os avisos de{" "}
                  {finance.payableError && finance.receivableError
                    ? "contas a pagar e a receber"
                    : finance.payableError
                      ? "contas a pagar"
                      : "contas a receber"}
                  .
                </p>
              )}
              {financeGroups.map((item) => (
                <button
                  key={`${item.kind}:${item.status}`}
                  type="button"
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-offset-[-2px]"
                  onClick={() => {
                    setOpen(false);
                    void navigate({
                      to: item.kind === "payable" ? "/contas-a-pagar" : "/financeiro-propostas",
                      search: { status: item.status },
                    });
                  }}
                >
                  {item.kind === "payable" ? (
                    <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <ArrowDownLeft className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {item.kind === "payable" ? "A pagar" : "A receber"} ·{" "}
                      {dueAlertLabels[item.status]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.count} conta(s) ·{" "}
                      {(item.cents / 100).toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.status === "overdue" ? "bg-red-500" : item.status === "today" ? "bg-amber-500" : "bg-blue-500"}`}
                  />
                </button>
              ))}
              {!finance.loading &&
                !finance.payableError &&
                !finance.receivableError &&
                !financeCount && (
                  <p className="px-4 pb-3 text-xs text-muted-foreground">
                    Nenhuma conta vencida ou a vencer nos próximos 7 dias.
                  </p>
                )}
            </section>
          )}
          {items.length === 0 && !finance && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Sem notificações</p>
          )}
          {items.map((n) => (
            <div
              key={n.id}
              className={`group relative flex cursor-pointer gap-3 border-b px-4 py-3 text-sm transition hover:bg-muted/50 ${
                !n.is_read ? "bg-primary/5" : ""
              }`}
              onClick={() => openNotification(n)}
            >
              {!n.is_read && (
                <span className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-primary" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium leading-tight">{n.title}</p>
                {n.body && (
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>
                )}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ptBR })}
                </p>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  remove(n.id);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
        {user && <PushNotificationToggle userId={user.id} />}
      </PopoverContent>
    </Popover>
  );
}
