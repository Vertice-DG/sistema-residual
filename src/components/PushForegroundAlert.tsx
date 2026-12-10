import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { readOpenRequest, readPushMessage, tappedNotification } from "@/lib/push-message";
import { swapShownNotifications, takeOpenRequest } from "@/lib/web-push";

// Liga as notificações do celular à tela do sistema, no iPhone e no Android:
// - com o sistema aberto, mostra o aviso em destaque (o celular pode não mostrar o banner);
// - ao tocar numa notificação, leva para a aba que notificou. No Android o toque chega
//   pelo service worker; no iPhone não chega, e o sistema descobre a notificação tocada
//   vendo qual saiu da central de notificações.
export function PushForegroundAlert() {
  const router = useRouter();
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const here = () => window.location.pathname + window.location.search + window.location.hash;
    const go = (path: string | null) => {
      if (path && path !== here()) router.history.push(path);
    };
    let lastCheck = 0;
    const consumePending = async () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck < 1500) return;
      lastCheck = Date.now();
      const path = readOpenRequest(await takeOpenRequest(), Date.now(), window.location.origin);
      go(path);
      // A lista da central é sempre atualizada; só decide a aba se não havia pedido.
      await openTapped(!path);
    };
    // No iPhone o toque não avisa o sistema, mas a notificação tocada sai da central.
    const openTapped = async (navigate: boolean) => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.getNotifications) return;
      const current = (await reg.getNotifications()).map((n) => ({
        tag: n.tag,
        url: String((n.data as { url?: string } | null)?.url ?? ""),
        at: (n as Notification & { timestamp?: number }).timestamp ?? Date.now(),
      }));
      const before = await swapShownNotifications(current);
      const tapped = tappedNotification(
        before,
        current.map((n) => n.tag),
      );
      if (tapped && navigate)
        go(
          readOpenRequest(
            { type: "residual-open", url: tapped.url },
            Date.now(),
            window.location.origin,
          ),
        );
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
