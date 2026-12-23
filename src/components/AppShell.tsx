import { useDataSource } from "@/hooks/use-data-source";
/**
 * Moldura compartilhada das telas internas: menu, identidade Residual, tema e notificações.
 * Não contém regras de uma tela específica; novas áreas devem ser adicionadas em `allNav`.
 */
import { canManageChatGpt } from "@/lib/chatgpt-connection";
import {
  CLIENT_DOCUMENTS_PATH,
  DOCUMENTS_ONLY,
  DOCUMENTS_PATH,
  HOME_PATH,
  PROPOSALS_PATH,
  DUMPSTERS_PATH,
  WAREHOUSE_PATH,
  OPERATIONS_PATH,
  CALCULATION_PATH,
  PAINEL_PATH,
} from "@/lib/app-mode";
import { Bot, Calculator, Container, FileSignature, ClipboardList, Warehouse } from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";
import { usePayableAlerts } from "@/hooks/use-payable-alerts";
import { seesPayableAlerts } from "@/lib/finance-access";
import { useAuth } from "@/hooks/use-auth";
import { useTasks } from "@/hooks/use-data";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard,
  ListChecks,
  Users,
  Building2,
  Factory,
  Settings,
  LogOut,
  Moon,
  Sun,
  PanelLeft,
  PanelRight,
  Trash2,
  PanelsTopLeft,
  ChevronDown,
  FileText,
  Recycle,
  MapPinned,
  KeyRound,
  ClipboardCheck,
  HandCoins,
  Wallet,
} from "lucide-react";
import { EnvironmentSwitch } from "@/components/EnvironmentSwitch";
import { NotificationBell } from "@/components/NotificationBell";
import { PushForegroundAlert } from "@/components/PushForegroundAlert";
import { AssignmentPopup } from "@/components/AssignmentPopup";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import jacobyLogoFull from "@/assets/residual-logo-transparent.png";
import jacobyLogoDark from "@/assets/residual-logo-dark.png";
import { JacobyMark } from "@/components/JacobyMark";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { supabase } from "@/integrations/supabase/client";

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "light";
    const stored = localStorage.getItem("theme");
    if (stored === "dark" || stored === "light") return stored;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === "dark" ? "light" : "dark")) };
}

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
  permission?: string;
  chatGptOnly?: boolean;
  tab?: "faturamento2" | "configuracoes";
};
const operationsNav = {
  to: OPERATIONS_PATH,
  label: "Operacional",
  icon: ClipboardList,
  permission: "operations",
};
const calculationNav = {
  to: CALCULATION_PATH,
  label: "Memória de cálculo",
  icon: Calculator,
  permission: "calculation_memory",
};
const warehouseNav = {
  to: WAREHOUSE_PATH,
  label: "Armazém",
  icon: Warehouse,
  permission: "warehouse",
};
const advisoryNav = {
  to: "/assessoria",
  label: "Assessoria",
  icon: ClipboardCheck,
  permission: "advisory",
};
const allNav: readonly NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard" },
  { to: "/tasks", label: "Gestão de Projetos", icon: ListChecks, permission: "tasks" },
  {
    to: "/portal/residuos",
    label: "Boletim de Medição",
    icon: Recycle,
    permission: "billing",
    tab: "faturamento2",
  },
  advisoryNav,
  operationsNav,
  warehouseNav,
  { to: "/clients", label: "Clientes", icon: Building2, permission: "clients" },
  { to: "/terceirizados", label: "Terceirizados", icon: Factory, permission: "outsourced" },
  { to: "/portal/documentos", label: "Documentos", icon: FileText, permission: "documents" },
  { to: "/portal", label: "Portal do Cliente", icon: PanelsTopLeft },
  { to: "/financeiro", label: "Faturamento", icon: HandCoins, permission: "finance" },
  { to: "/contas-a-receber", label: "Financeiro", icon: Wallet, permission: "finance" },
  {
    to: "/portal/residuos",
    label: "Configurações de movimentação",
    icon: Settings,
    permission: "movement_settings",
    tab: "configuracoes",
  },
  { to: "/users", label: "Usuários", icon: Users, adminOnly: true },
  { to: "/trash", label: "Lixeira", icon: Trash2, permission: "trash" },
  { to: "/integracoes-chatgpt", label: "Assistente IA", icon: Bot, chatGptOnly: true },
  { to: "/settings", label: "Personalizar", icon: Settings, permission: "settings" },
] as const;

export function AppShell({
  children,
  showClientIso = false,
}: {
  children: ReactNode;
  showClientIso?: boolean;
}) {
  const { profile, user, signOut, isAdmin, isClient, hasPermission } = useAuth();
  const nav = useMemo(() => {
    // Administradores também precisam gerenciar logins e senhas neste modo.
    if (DOCUMENTS_ONLY)
      return isClient
        ? [
            ...allNav.filter((item) => item.to === CLIENT_DOCUMENTS_PATH),
            { to: "/portal/financeiro", label: "Financeiro", icon: Wallet } as NavItem,
          ]
        : (
            [
              { to: PAINEL_PATH, label: "Painel", icon: LayoutDashboard, permission: "advisory" },
              {
                to: PROPOSALS_PATH,
                label: "Propostas",
                icon: FileSignature,
                permission: "proposals",
              },
              {
                to: "/contratos",
                label: "Contratos",
                icon: FileSignature,
                permission: "proposals",
              },
              advisoryNav,
              operationsNav,
              calculationNav,
              {
                to: DUMPSTERS_PATH,
                label: "Cadastro de Equipamentos",
                icon: Container,
                permission: "dumpsters",
              },
              { to: DOCUMENTS_PATH, label: "Documentos", icon: FileText, permission: "documents" },
              warehouseNav,
              {
                to: "/financeiro-propostas",
                label: "Financeiro",
                icon: Wallet,
                permission: "finance",
              },
              { to: "/clientes", label: "Clientes", icon: Building2, permission: "clients" },
              ...(isAdmin
                ? [{ to: "/users", label: "Usuários", icon: Users, adminOnly: true }]
                : []),
            ] as NavItem[]
          ).filter((item) => !item.permission || hasPermission(item.permission));
    const visibleItems = allNav.filter(
      (item) =>
        (!item.adminOnly || isAdmin) &&
        (!item.chatGptOnly || canManageChatGpt(user?.id, isAdmin, isClient, import.meta.env.DEV)) &&
        (item.to === "/portal"
          ? isClient || hasPermission("portal_units") || hasPermission("portal_reports")
          : !item.permission || hasPermission(item.permission)),
    );
    // Para a equipe interna, o Portal do Cliente é um bloco auxiliar e fica no
    // fim do menu, depois de Personalizar. No perfil Cliente preservamos a
    // ordem original, pois o portal é a navegação principal desse usuário.
    if (isClient) return visibleItems;
    const portalItem = visibleItems.find((item) => item.to === "/portal");
    return portalItem
      ? [...visibleItems.filter((item) => item.to !== "/portal"), portalItem]
      : visibleItems;
  }, [isAdmin, isClient, hasPermission, user?.id]);

  useEffect(() => {
    if (isAdmin) void (supabase.rpc("jacoby_process_document_alerts") as any);
  }, [isAdmin, user?.id]);

  const { theme, toggle } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window === "undefined") return true;
    const stored = localStorage.getItem("sidebar-open");
    return stored === null ? true : stored === "true";
  });
  useEffect(() => {
    localStorage.setItem("sidebar-open", String(sidebarOpen));
  }, [sidebarOpen]);
  // No celular o menu é uma sobreposição de tela cheia: começa sempre fechado
  // e não herda a preferência "menu expandido" do computador.
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeWasteTab = useRouterState({
    select: (s) => (s.location.search as { aba?: string }).aba,
  });
  const portalActive =
    pathname === "/portal/unidades" ||
    pathname === "/portal/conta" ||
    pathname === "/portal/documentos" ||
    pathname === "/portal/movimentacoes" ||
    pathname === "/portal/projetos" ||
    (pathname === "/portal/residuos" && activeWasteTab === "relatorios");
  const initials = (profile?.full_name || user?.email || "?").slice(0, 2).toUpperCase();

  return (
    <div className="flex min-h-screen bg-background">
      <PushForegroundAlert />
      <aside
        className={`hidden shrink-0 flex-col text-sidebar-foreground transition-all duration-300 md:flex ${
          sidebarOpen ? "w-56" : "w-16 items-center"
        }`}
        style={{ background: "var(--gradient-sidebar)" }}
      >
        <div className={`jacoby-sidebar-brand ${sidebarOpen ? "px-4 py-5" : "px-2 py-5"}`}>
          {sidebarOpen ? (
            <>
              <Link to={HOME_PATH} className="jacoby-sidebar-brand__link" title="Ir para o início">
                <img
                  src={jacobyLogoFull}
                  alt="Residual Assessoria em Meio Ambiente"
                  className="jacoby-sidebar-brand__full dark:hidden"
                />
                <img
                  src={jacobyLogoDark}
                  alt="Residual Assessoria em Meio Ambiente"
                  className="jacoby-sidebar-brand__full hidden dark:block"
                />
              </Link>
            </>
          ) : (
            <Link to={HOME_PATH} className="group rounded-xl" title="Ir para o início">
              <JacobyMark className="h-10 w-10" />
            </Link>
          )}
        </div>

        <div className={`flex ${sidebarOpen ? "justify-end px-3" : "justify-center"} mb-2`}>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
            onClick={() => setSidebarOpen((o) => !o)}
            title={sidebarOpen ? "Recolher menu" : "Expandir menu"}
          >
            {sidebarOpen ? <PanelLeft className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
          </Button>
        </div>

        <nav className="flex-1 space-y-1 px-3">
          {nav.map((n) => {
            if (n.to === "/contas-a-receber" || n.to === "/financeiro-propostas")
              return <FinanceNavGroup key="finance" expanded={sidebarOpen} pathname={pathname} />;
            if (n.to === "/portal")
              return (
                <PortalNavGroup
                  key="portal"
                  expanded={sidebarOpen}
                  active={portalActive}
                  isClient={isClient}
                  showClientIso={showClientIso}
                  hasPermission={hasPermission}
                />
              );
            const Active = n.tab
              ? pathname === n.to && activeWasteTab === n.tab
              : pathname === n.to || pathname.startsWith(n.to + "/");
            const Icon = n.icon;
            return (
              <Link
                key={`${n.to}:${n.tab ?? ""}`}
                to={n.to}
                search={n.tab ? { aba: n.tab } : undefined}
                data-active={Active}
                className={`jacoby-nav-link flex items-center gap-3 rounded-lg ${
                  sidebarOpen ? "px-3 py-2 text-sm" : "justify-center px-2 py-2 text-sm"
                } ${
                  Active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/50"
                }`}
                title={n.label}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {sidebarOpen && <span className="truncate">{n.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div
          className={`border-t border-sidebar-border p-3 ${sidebarOpen ? "" : "flex flex-col items-center gap-2"}`}
        >
          <div
            className={`flex items-center gap-3 rounded-lg p-2 ${sidebarOpen ? "" : "flex-col"}`}
          >
            <Avatar className="h-8 w-8">
              <AvatarImage
                src={profile?.avatar_url || undefined}
                alt={profile?.full_name || user?.email || "Usuário"}
              />
              <AvatarFallback className="bg-sidebar-primary text-sidebar-primary-foreground text-xs">
                {initials}
              </AvatarFallback>
            </Avatar>
            {sidebarOpen && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{profile?.full_name || user?.email}</p>
                <p className="truncate text-xs text-sidebar-foreground/60">{user?.email}</p>
              </div>
            )}
            <div className={`flex ${sidebarOpen ? "gap-1" : "flex-col gap-2"}`}>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                onClick={toggle}
                title={theme === "dark" ? "Modo claro" : "Modo escuro"}
              >
                {theme === "dark" ? (
                  <Sun key="sun" className="h-4 w-4 animate-in spin-in-90 fade-in duration-300" />
                ) : (
                  <Moon key="moon" className="h-4 w-4 animate-in spin-in-90 fade-in duration-300" />
                )}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                onClick={signOut}
                title="Sair"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile sidebar toggle header */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between gap-2 bg-background border-b px-3 py-2">
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          onClick={() => setMobileMenuOpen((o) => !o)}
          aria-label="Abrir menu"
        >
          <PanelLeft className="h-5 w-5" />
        </Button>
        <span className="group flex min-w-0 items-center gap-2 font-display font-bold tracking-tight text-primary">
          <JacobyMark className="h-7 w-7 shrink-0" />
          <span className="hidden truncate min-[480px]:inline">Residual</span>
        </span>
        <div id="app-updates-mobile" />
        {!isClient && !DOCUMENTS_ONLY && <EnvironmentSwitch active="management" />}
        <NotificationBell />
      </div>

      {/* Mobile overlay sidebar */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="w-56 max-w-[85vw] bg-background border-r flex min-h-0 flex-col"
            style={{ background: "var(--gradient-sidebar)" }}
          >
            <div className="flex items-center justify-between px-5 py-4">
              <div className="group flex items-center gap-2">
                <JacobyMark className="h-9 w-9 shrink-0" />
                <span className="font-display text-lg font-bold tracking-tight text-primary">
                  Residual
                </span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
              >
                <PanelLeft className="h-5 w-5" />
              </Button>
            </div>
            <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-2">
              {nav.map((n) => {
                if (n.to === "/contas-a-receber" || n.to === "/financeiro-propostas")
                  return (
                    <FinanceNavGroup
                      key="finance"
                      expanded
                      pathname={pathname}
                      onNavigate={() => setMobileMenuOpen(false)}
                    />
                  );
                if (n.to === "/portal")
                  return (
                    <PortalNavGroup
                      key="portal"
                      expanded
                      active={portalActive}
                      isClient={isClient}
                      showClientIso={showClientIso}
                      hasPermission={hasPermission}
                      onNavigate={() => setMobileMenuOpen(false)}
                    />
                  );
                const Active = n.tab
                  ? pathname === n.to && activeWasteTab === n.tab
                  : pathname === n.to || pathname.startsWith(n.to + "/");
                const Icon = n.icon;
                return (
                  <Link
                    key={`${n.to}:${n.tab ?? ""}`}
                    to={n.to}
                    search={n.tab ? { aba: n.tab } : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    data-active={Active}
                    className={`jacoby-nav-link flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                      Active
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/50"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {n.label}
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-sidebar-border p-3">
              <div className="flex items-center gap-3 rounded-lg p-2">
                <Avatar className="h-8 w-8">
                  <AvatarImage
                    src={profile?.avatar_url || undefined}
                    alt={profile?.full_name || user?.email || "Usuário"}
                  />
                  <AvatarFallback className="bg-sidebar-primary text-sidebar-primary-foreground text-xs">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {profile?.full_name || user?.email}
                  </p>
                  <p className="truncate text-xs text-sidebar-foreground/60">{user?.email}</p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={toggle}
                  title={theme === "dark" ? "Modo claro" : "Modo escuro"}
                >
                  {theme === "dark" ? (
                    <Sun key="sun" className="h-4 w-4 animate-in spin-in-90 fade-in duration-300" />
                  ) : (
                    <Moon
                      key="moon"
                      className="h-4 w-4 animate-in spin-in-90 fade-in duration-300"
                    />
                  )}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={signOut}
                  title="Sair"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <main className="flex-1 overflow-x-hidden md:pt-0 pt-12">
        <div className="hidden md:flex sticky top-0 z-30 items-center justify-between px-4 py-2 bg-background/80 backdrop-blur border-b">
          <span />
          <div className="flex items-center gap-3">
            <div id="app-updates-desktop" />
            {!isClient && !DOCUMENTS_ONLY && <EnvironmentSwitch active="management" />}
            <NotificationBell />
          </div>
        </div>
        {children}
      </main>
      <AssignmentPopup />
    </div>
  );
}

function PortalNavGroup({
  expanded,
  active,
  isClient,
  showClientIso,
  hasPermission,
  onNavigate,
}: {
  expanded: boolean;
  active: boolean;
  isClient: boolean;
  showClientIso: boolean;
  hasPermission: (permission: string) => boolean;
  onNavigate?: () => void;
}) {
  const { data: portalTasks = [] } = useTasks();
  const hasPendingRequests =
    isClient &&
    portalTasks.some(
      (task) =>
        task.client_portal_visible && task.client_document_request && task.status !== "done",
    );
  const item =
    "jacoby-nav-link flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent/50";
  if (!expanded)
    return (
      <div
        title="Portal do Cliente"
        className={`flex justify-center rounded-lg px-2 py-2 ${active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground"}`}
      >
        <PanelsTopLeft className="h-4 w-4" />
      </div>
    );
  return (
    <Collapsible defaultOpen={active} className="space-y-1">
      <CollapsibleTrigger
        data-active={active}
        className={`jacoby-nav-link group/portal flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm ${active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/50"}`}
      >
        <PanelsTopLeft className="h-4 w-4" />
        <span className="flex-1 text-left">Portal do Cliente</span>
        <ChevronDown className="h-4 w-4 transition-transform duration-200 group-data-[state=open]/portal:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-1 pl-4">
        {isClient && (
          <Link to="/portal/movimentacoes" onClick={onNavigate} className={item}>
            <ClipboardCheck className="h-4 w-4" />
            Movimentações
          </Link>
        )}
        {isClient && (
          <Link to="/portal/projetos" onClick={onNavigate} className={item}>
            <ListChecks className="h-4 w-4" />
            Gestão de projetos
          </Link>
        )}
        {isClient && (
          <Link to="/portal/documentos" onClick={onNavigate} className={item}>
            <FileText className="h-4 w-4" />
            Documentos
          </Link>
        )}
        {isClient && (
          <Link to="/portal/entregas" onClick={onNavigate} className={item}>
            <ClipboardCheck className="h-4 w-4" />
            <span className="flex-1">Solicitações</span>
            {hasPendingRequests && (
              <span
                className="h-2 w-2 rounded-full bg-destructive"
                aria-label="Há solicitações pendentes"
              />
            )}
          </Link>
        )}
        {isClient && (
          <Link to="/portal/boletins" onClick={onNavigate} className={item}>
            <FileText className="h-4 w-4" />
            Boletins emitidos
          </Link>
        )}
        {(isClient || hasPermission("portal_units")) && (
          <Link to="/portal/unidades" onClick={onNavigate} className={item}>
            <MapPinned className="h-4 w-4" />
            Unidades e pátios
          </Link>
        )}
        {(isClient || hasPermission("portal_reports")) && (
          <Link
            to="/portal/residuos"
            search={{ aba: "relatorios" }}
            onClick={onNavigate}
            className={item}
          >
            Relatórios
          </Link>
        )}
        {showClientIso && (
          <Link to="/iso/dashboard" onClick={onNavigate} className={item}>
            <ClipboardCheck className="h-4 w-4" />
            Gestão ISO
          </Link>
        )}
        {isClient && (
          <Link to="/portal/conta" onClick={onNavigate} className={item}>
            <KeyRound className="h-4 w-4" />
            Minha conta
          </Link>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

type FinanceNavProps = { expanded: boolean; pathname: string; onNavigate?: () => void };
function FinanceNavGroup(props: FinanceNavProps) {
  const { user, hasPermission } = useAuth();
  const source = useDataSource();
  return source?.mode !== "test" && seesPayableAlerts(user?.id, hasPermission("finance")) ? (
    <AlertedFinanceNav {...props} />
  ) : (
    <FinanceNav {...props} alertCount={0} />
  );
}
function AlertedFinanceNav(props: FinanceNavProps) {
  const { urgent } = usePayableAlerts();
  return <FinanceNav {...props} alertCount={urgent.length} />;
}
function FinanceNav({
  expanded,
  pathname,
  onNavigate,
  alertCount,
}: FinanceNavProps & { alertCount: number }) {
  const active = [
    "/financeiro-propostas",
    "/configuracoes-financeiro",
    "/contas-a-pagar",
    "/contas-a-receber",
    "/centros-de-custo",
    "/bancos",
    "/relatorios-financeiros",
    "/cartoes",
  ].includes(pathname);
  const [open, setOpen] = useState(active);
  useEffect(() => {
    if (active) setOpen(true);
  }, [active]);
  const links = DOCUMENTS_ONLY
    ? [
        ["/financeiro-propostas", "Receitas"],
        ["/contas-a-pagar", "Despesas"],
        ["/configuracoes-financeiro", "Configurações"],
      ]
    : [
        ["/contas-a-pagar", "Despesas"],
        ["/contas-a-receber", "Receitas"],
        ["/centros-de-custo", "Centros de custo"],
        ["/bancos", "Bancos e contas"],
        ["/cartoes", "Cartões de crédito"],
        ["/relatorios-financeiros", "Relatórios"],
      ];
  const alertLabel = `${alertCount} conta(s) vencida(s) ou vencendo hoje`;
  const item =
    "jacoby-nav-link flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent/50";
  if (!expanded)
    return (
      <Link
        to={DOCUMENTS_ONLY ? "/financeiro-propostas" : "/contas-a-pagar"}
        title={alertCount ? `Financeiro: ${alertLabel}` : "Financeiro"}
        className={item + " relative justify-center"}
      >
        <Wallet className="h-4 w-4" />
        {alertCount > 0 && <span className="jacoby-alert-dot absolute right-2 top-1.5" />}
      </Link>
    );
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-1">
      <CollapsibleTrigger
        data-active={active}
        className={`jacoby-nav-link group/finance flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm ${active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/50"}`}
      >
        <Wallet className="h-4 w-4 shrink-0" />
        <span className="flex-1 text-left">Financeiro</span>
        {alertCount > 0 && <span className="jacoby-alert-dot" title={alertLabel} />}
        <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]/finance:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-1 pl-4">
        {links.map(([to, label]) => (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            data-active={pathname === to}
            className={item + (pathname === to ? " bg-sidebar-accent/50" : "")}
          >
            <span className="flex-1">{label}</span>
            {to === "/contas-a-pagar" && alertCount > 0 && (
              <span
                aria-label={alertLabel}
                className="rounded-full bg-destructive px-1.5 text-xs font-bold leading-5 text-destructive-foreground"
              >
                {alertCount}
              </span>
            )}
          </Link>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
