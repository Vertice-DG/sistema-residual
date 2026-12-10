import { useState } from "react";
import { clearTrace, readTrace, type TraceItem } from "@/lib/web-push";

const time = (at: number) =>
  new Date(at).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

// Diagnóstico temporário: mostra o que o aparelho anotou em cada notificação,
// para descobrir em que passo o toque deixa de abrir a aba certa.
export function NotificationTrace() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<TraceItem[] | null>(null);
  const load = async () => setItems((await readTrace()).slice().reverse());
  const standalone =
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const permission = typeof Notification === "undefined" ? "indisponível" : Notification.permission;
  const worker =
    typeof navigator !== "undefined" && "serviceWorker" in navigator
      ? navigator.serviceWorker.controller
        ? "ativo"
        : "não controla esta tela"
      : "indisponível";

  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
        className="mx-auto block min-h-11 px-4 text-xs text-muted-foreground underline-offset-4 hover:underline"
      >
        Diagnóstico das notificações
      </button>
    );

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Diagnóstico das notificações</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="min-h-10 px-2 text-xs text-muted-foreground"
        >
          Fechar
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        App instalado: {standalone ? "sim" : "não"} · Permissão: {permission} · Serviço de
        notificações: {worker}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-10 rounded-md border px-3 text-xs font-medium"
        >
          Atualizar
        </button>
        <button
          type="button"
          onClick={async () => {
            await clearTrace();
            await load();
          }}
          className="min-h-10 rounded-md border px-3 text-xs font-medium"
        >
          Limpar
        </button>
      </div>
      {items === null ? (
        <p className="text-xs text-muted-foreground">Carregando…</p>
      ) : items.length ? (
        <ol className="divide-y">
          {items.map((t, i) => (
            <li key={`${t.at}-${i}`} className="py-2">
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {time(t.at)}
              </span>{" "}
              <span className="font-medium">{t.step}</span>
              {t.detail && (
                <span className="block break-all text-xs text-muted-foreground">{t.detail}</span>
              )}
              {t.v && t.v !== "app" && (
                <span className="block text-[11px] text-muted-foreground">versão {t.v}</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">Nada anotado ainda.</p>
      )}
    </section>
  );
}
