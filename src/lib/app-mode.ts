/**
 * Modo temporário "só Documentos".
 *
 * Enquanto estiver `true`, o menu mostra apenas Documentos (no computador e no
 * celular), o início do sistema abre direto nessa tela e as demais áreas
 * redirecionam para ela. Para reativar o sistema completo, troque para `false`.
 */
export const DOCUMENTS_ONLY = true;

/** Documentos da própria empresa (equipe interna). */
export const DOCUMENTS_PATH = "/documentos" as const;
/** Documentos do cliente, no portal (perfil Cliente). */
export const CLIENT_DOCUMENTS_PATH = "/portal/documentos" as const;

/** Propostas comerciais (equipe interna). Liberada também no modo "só Documentos". */
export const PROPOSALS_PATH = "/propostas" as const;
/** Cadastro de Equipamentos: caçambas, veículos e catálogo de tipos (equipe interna). */
export const DUMPSTERS_PATH = "/equipamentos" as const;
export const OPERATIONS_PATH = "/operacional" as const;
export const WAREHOUSE_PATH = "/armazem" as const;
/** Memória de cálculo das coletas, por cliente (equipe interna). */
export const CALCULATION_PATH = "/memoria-de-calculo" as const;
/** Painel da assessoria: tela inicial da equipe com acesso à Assessoria. */
export const PAINEL_PATH = "/painel" as const;
/** Áreas internas abertas enquanto DOCUMENTS_ONLY estiver ativo. */
export const isAllowedInternalPath = (pathname: string) =>
  pathname === "/contratos-ativos" ||
  pathname === "/contratos" ||
  pathname === PAINEL_PATH ||
  pathname === "/assessoria" ||
  pathname === "/clientes" ||
  pathname === "/financeiro-propostas" ||
  pathname === "/contas-a-pagar" ||
  pathname === "/configuracoes-financeiro" ||
  pathname === DOCUMENTS_PATH ||
  pathname === OPERATIONS_PATH ||
  pathname === CALCULATION_PATH ||
  pathname === WAREHOUSE_PATH ||
  pathname === DUMPSTERS_PATH ||
  pathname === PROPOSALS_PATH ||
  pathname.startsWith(`${PROPOSALS_PATH}/`);

/** Tela inicial depois do login. */
// Quem não tem acesso à Assessoria é levado do painel para Documentos.
export const HOME_PATH = DOCUMENTS_ONLY ? PAINEL_PATH : ("/dashboard" as const);
