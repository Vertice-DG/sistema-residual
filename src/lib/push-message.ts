export type PushMessage = { title: string; body: string; path: string | null };

// Lê o aviso que o service worker manda para a tela aberta. O caminho só é
// aceito se for do próprio sistema; qualquer outro destino é descartado.
export function readPushMessage(data: unknown, origin: string): PushMessage | null {
  if (!data || typeof data !== "object") return null;
  const msg = data as Record<string, unknown>;
  if (msg.type !== "residual-push") return null;
  const title = String(msg.title ?? "").trim();
  if (!title) return null;
  let path: string | null = null;
  try {
    const url = new URL(String(msg.url ?? ""));
    if (url.origin === origin) path = url.pathname + url.search + url.hash;
  } catch {
    path = null;
  }
  return { title, body: String(msg.body ?? ""), path };
}
