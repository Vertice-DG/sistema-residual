import { timingSafeEqual } from "node:crypto";

export function authorized(header: string | null, secret: string | undefined) {
  if (!secret || secret.length < 32 || !header || header.length > 512) return false;
  const actual = new TextEncoder().encode(header);
  const expected = new TextEncoder().encode(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function allowedEndpoint(value: string) {
  try {
    const url = new URL(value);
    return (
      value.length <= 2000 &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (!url.port || url.port === "443") &&
      url.pathname.length > 1 &&
      (url.hostname === "fcm.googleapis.com" ||
        url.hostname === "updates.push.services.mozilla.com" ||
        /^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname))
    );
  } catch {
    return false;
  }
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
export function pathFor(n: {
  type: string;
  task_id: string | null;
  metadata?: Record<string, unknown>;
}) {
  if (n.type === "finance_due") {
    const path = String(n.metadata?.path ?? "");
    return /^\/(contas-a-pagar|financeiro-propostas)\?status=(overdue|today|upcoming)$/.test(path)
      ? path
      : "/financeiro-propostas";
  }
  if (n.type === "contract_signed") return "/contratos";
  if (n.type === "calculation_pending") return "/memoria-de-calculo?situacao=pendentes";
  if (n.type === "equipment_maintenance") {
    const equipment = String(n.metadata?.equipment_id ?? ""), dumpster = String(n.metadata?.dumpster_id ?? "");
    return UUID.test(equipment) ? `/equipamentos?aba=veiculos&manutencao=${equipment}` : UUID.test(dumpster) ? `/equipamentos?manutencao=${dumpster}` : "/equipamentos";
  }
  if (n.type === "proposal_accepted") {
    const id = String(n.metadata?.proposal_id ?? "");
    return UUID.test(id) ? `/propostas/${id}` : "/propostas";
  }
  if (n.type === "document_expiry" || n.type === "push_test") return "/documentos";
  if (n.task_id && UUID.test(n.task_id))
    return `/tasks/list?task=${encodeURIComponent(n.task_id)}&mine=true`;
  return "/documentos";
}

export function deliveryOutcome(status?: number) {
  if (status === 404 || status === 410) return "gone";
  return !status || status === 408 || status === 429 || status >= 500 ? "retry" : "failed";
}

// Um novo intervalo deve alertar novamente mesmo se o aviso anterior continuar
// na tela bloqueada. Retries do mesmo intervalo conservam a mesma identificação.
export function pushWindow(
  n: {
    notification_id: string;
    type: string;
    metadata: Record<string, unknown>;
  },
  now = Date.now(),
) {
  const window = Number(n.metadata.reminder_window);
  if (
    n.type === "finance_due" &&
    n.metadata.status !== "upcoming" &&
    Number.isSafeInteger(window) &&
    window > 0
  ) {
    return {
      tag: `${n.notification_id}:${window}`,
      ttl: Math.max(1, Math.min(1200, Math.ceil(((window + 1) * 1200_000 - now) / 1000))),
    };
  }
  return { tag: n.notification_id, ttl: n.type === "finance_due" ? 3600 : 86400 };
}
