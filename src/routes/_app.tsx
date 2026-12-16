import { createFileRoute, Outlet, Navigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { FinanceAlertsPopup } from "@/components/FinanceAlertsPopup";
import { AppShell } from "@/components/AppShell";
import { ClientImpersonationBanner } from "@/components/ClientImpersonationBanner";
import { useQuery } from "@tanstack/react-query";
import { getClientIsoWorkspaceId, isoRemoteEnabled } from "@/lib/iso-remote";
import { DataSourceProvider } from "@/hooks/use-data-source";
import { DataSourceView, reviewTabs } from "@/components/DataSourceView";
import { IsoShell } from "@/components/iso/IsoShell";
import {
  CLIENT_DOCUMENTS_PATH,
  DOCUMENTS_ONLY,
  DOCUMENTS_PATH,
  PROPOSALS_PATH,
  DUMPSTERS_PATH,
  WAREHOUSE_PATH,
  OPERATIONS_PATH,
  PAINEL_PATH,
  isAllowedInternalPath,
} from "@/lib/app-mode";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

function AppLayout() {
  const { user, session, profile, loading, isAdmin, isClient, hasPermission } = useAuth();
  const search = useRouterState({ select: (state) => state.location.search }) as {
    aba?: string;
    demonstracao?: string | number;
    authorization_id?: string;
  };
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isIso = pathname === "/iso" || pathname.startsWith("/iso/");
  const clientIso = useQuery({
    queryKey: ["client-iso-workspace", user?.id],
    queryFn: getClientIsoWorkspaceId,
    enabled: Boolean(user && isClient && !loading),
    retry: false,
    staleTime: 30_000,
  });
  const clientIsoId = !clientIso.isError ? (clientIso.data ?? undefined) : undefined;
  // A prévia ISO usa apenas dados deste navegador. Deixe-a acessível no Vite
  // para revisão visual sem alterar a autenticação do sistema publicado.
  if (import.meta.env.DEV && isIso && !isoRemoteEnabled && !user)
    return (
      <IsoShell>
        <Outlet />
      </IsoShell>
    );
  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        Carregando…
      </div>
    );
  }
  if (!user)
    return (
      <Navigate
        to="/auth"
        search={{
          autorizacao: pathname === "/integracoes-chatgpt" ? search.authorization_id : undefined,
        }}
      />
    );
  // A gestão de acessos continua disponível aos administradores neste modo.
  if (DOCUMENTS_ONLY) {
    if (
      isClient
        ? pathname !== CLIENT_DOCUMENTS_PATH && pathname !== "/portal/financeiro"
        : !isAllowedInternalPath(pathname) && !(isAdmin && pathname === "/users")
    )
      return <Navigate to={isClient ? CLIENT_DOCUMENTS_PATH : DOCUMENTS_PATH} replace />;
  }
  if (pathname === "/clientes" && (isClient || !hasPermission("clients")))
    return <Navigate to={DOCUMENTS_PATH} replace />;
  if (
    (pathname === "/assessoria" || pathname === PAINEL_PATH) &&
    (isClient || !hasPermission("advisory"))
  )
    return <Navigate to={DOCUMENTS_PATH} replace />;
  if (pathname === "/financeiro-propostas" && (isClient || !hasPermission("finance")))
    return <Navigate to={DOCUMENTS_PATH} replace />;
  if (pathname === OPERATIONS_PATH && (isClient || !hasPermission("operations")))
    return <Navigate to={DOCUMENTS_PATH} replace />;
  if (pathname === WAREHOUSE_PATH && (isClient || !hasPermission("warehouse")))
    return <Navigate to={DOCUMENTS_PATH} replace />;
  if (!isClient && pathname === DUMPSTERS_PATH && !hasPermission("dumpsters") && !(search.aba === "veiculos" && hasPermission("documents"))) {
    return <Navigate to={DOCUMENTS_PATH} replace />;
  }
  if (
    !isClient &&
    (pathname === "/contratos-ativos" ||
      pathname === "/contratos" ||
      pathname === PROPOSALS_PATH ||
      pathname.startsWith(`${PROPOSALS_PATH}/`)) &&
    !hasPermission("proposals")
  ) {
    return <Navigate to={DOCUMENTS_PATH} replace />;
  }
  // O cliente começa pela consulta operacional e navega somente nas áreas do portal.
  if (isClient && isIso && clientIso.isPending)
    return <div className="p-8 text-sm">Verificando acesso ao ISO…</div>;
  if (isClient && !pathname.startsWith("/portal/") && !(isIso && clientIsoId))
    return <Navigate to="/portal/movimentacoes" replace />;
  if (
    [
      "/financeiro",
      "/contas-a-receber",
      "/contas-a-pagar",
      "/configuracoes-financeiro",
      "/centros-de-custo",
      "/bancos",
      "/relatorios-financeiros",
      "/cartoes",
      "/despesas-recorrentes",
    ].some((p) => pathname === p || pathname.startsWith(p + "/")) &&
    !hasPermission("finance")
  )
    return <Navigate to="/dashboard" replace />;
  if (
    pathname === "/portal/residuos" &&
    ((search.aba === "configuracoes" && !hasPermission("movement_settings")) ||
      (search.aba === "faturamento" && !hasPermission("finance")))
  )
    return <Navigate to="/dashboard" replace />;
  if (isIso)
    return (
      <>
        <FinanceAlertsPopup />
        <IsoShell
          key={clientIsoId ?? "internal"}
          clientWorkspaceId={isClient ? clientIsoId : undefined}
        >
          <Outlet />
        </IsoShell>
        <ClientImpersonationBanner />
      </>
    );
  const reviewTab = pathname.startsWith("/propostas/")
    ? "Detalhe da proposta"
    : reviewTabs.get(pathname);
  const canSelectSource =
    !isClient &&
    session?.user.id === user.id &&
    profile?.id === user.id &&
    profile.email?.trim().toLowerCase() === "residual@master.com";
  const workspace = (
    <AppShell showClientIso={isClient && Boolean(clientIsoId)}>
      <FinanceAlertsPopup />
      {/* O painel mostra sempre os dados reais, então não oferece a troca de origem. */}
      {pathname === PAINEL_PATH ? (
        <Outlet />
      ) : (
        <DataSourceView tab={reviewTab}>
          <Outlet />
        </DataSourceView>
      )}
      <ClientImpersonationBanner />
    </AppShell>
  );
  return canSelectSource && !pathname.startsWith("/portal/") ? (
    <DataSourceProvider key={user.id}>{workspace}</DataSourceProvider>
  ) : (
    workspace
  );
}
