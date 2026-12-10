import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { readOpenRequest, readPushMessage } from "@/lib/push-message";
import { takeOpenRequest } from "@/lib/web-push";

// Liga as notificações do celular à tela do sistema, no iPhone e no Android:
// - com o sistema aberto, mostra o aviso em destaque (o celular pode não mostrar o banner);
// - ao tocar numa notificação, leva para a aba que notificou, mesmo quando o
//   iPhone abre o sistema pela página inicial em vez do destino pedido.
export function PushForegroundAlert() {
  const router = useRouter();
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const go = (path: string | null) => {
      if (!path) return;
      const here = window.location.pathname + window.location.search + window.location.hash;
      if (path !== here) router.history.push(path);
    };
    const consumePending = async () => {
      if (document.visibilityState !== "visible") return;
      go(readOpenRequest(await takeOpenRequest(), Date.now(), window.location.origin));
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "residual-open") {
        void takeOpenRequest();
        go(readOpenRequest(event.data, Date.now(), window.location.origin));
        return;
      }
      if (document.visibilityState !== "visible") return;
      const msg = readPushMessage(event.data, window.location.origin);
      if (!msg) return;
      if ("vibrate" in navigator) navigator.vibrate?.([180, 80, 180]);
      toast(msg.title, {
        description: msg.body || undefined,
        duration: 12000,
        action: msg.path ? { label: "Abrir", onClick: () => go(msg.path) } : undefined,
      });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", consumePending);
    window.addEventListener("focus", consumePending);
    void consumePending();
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", consumePending);
      window.removeEventListener("focus", consumePending);
    };
  }, [router]);
  return null;
}
