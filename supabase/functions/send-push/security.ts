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
  if (n.type === "document_expiry" || n.type === "push_test") return "/documentos";
  if (n.task_id && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(n.task_id))
    return `/tasks/list?task=${encodeURIComponent(n.task_id)}&mine=true`;
  return "/documentos";
}

export function deliveryOutcome(status?: number) {
  if (status === 404 || status === 410) return "gone";
  return !status || status === 408 || status === 429 || status >= 500 ? "retry" : "failed";
}
