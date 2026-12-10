import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { readPushMessage } from "@/lib/push-message";

// Com o sistema aberto na tela, o celular pode não mostrar o banner da notificação.
// O service worker repassa o aviso e esta tela mostra em destaque, com vibração no Android.
export function PushForegroundAlert() {
  const router = useRouter();
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (document.visibilityState !== "visible") return;
      const msg = readPushMessage(event.data, window.location.origin);
      if (!msg) return;
      if ("vibrate" in navigator) navigator.vibrate?.([180, 80, 180]);
      toast(msg.title, {
        description: msg.body || undefined,
        duration: 12000,
        action: msg.path
          ? { label: "Abrir", onClick: () => router.history.push(msg.path!) }
          : undefined,
      });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
  return null;
}
