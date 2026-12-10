export type PushMessage = { title: string; body: string; path: string | null };

// Lê o aviso que o service worker manda para a tela aberta. O caminho só é
// aceito se for do próprio sistema; qualquer outro destino é descartado.
export function readPushMessage(data: unknown, origin: string): PushMessage | null {
  if (!data || typeof data !== "object") return null;
  const msg = data as Record<string, unknown>;
  if (msg.type !== "residual-push") return null;
  const title = String(msg.title ?? "").trim();
  if (!title) return null;
  return { title, body: String(msg.body ?? ""), path: systemPath(msg.url, origin) };
}

function systemPath(value: unknown, origin: string): string | null {
  try {
    const url = new URL(String(value ?? ""));
    return url.origin === origin ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

export const OPEN_REQUEST_MAX_AGE = 120_000;

// Destino de uma notificação tocada: pela mensagem do service worker (sistema já
// aberto) ou pelo pedido guardado no aparelho, que vale por 2 minutos.
export function readOpenRequest(data: unknown, now: number, origin: string): string | null {
  if (!data || typeof data !== "object") return null;
  const req = data as Record<string, unknown>;
  if (req.type !== "residual-open") {
    const age = now - Number(req.at);
    if (req.type !== undefined || !(age >= 0 && age <= OPEN_REQUEST_MAX_AGE)) return null;
  }
  return systemPath(req.url, origin);
}
