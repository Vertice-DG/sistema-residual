import { supabase } from "@/integrations/supabase/client";
import type { ShownNotification } from "@/lib/push-message";

// Apenas a chave pública é distribuída no aplicativo.
export const VAPID_PUBLIC_KEY =
  "BHTAd1ZYlOYStaMRewi2nXV1estvjBWp0pUEmYmn6bCPB-XuX2OclojQWdwGEWTEhP1iPhBmFyP49AuUAoQGvLo";
export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";
const base = () => import.meta.env.BASE_URL || "/";
export const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);
export const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;
let operation: Promise<unknown> = Promise.resolve();
function exclusive<T>(action: () => Promise<T>) {
  const next = operation.catch(() => {}).then(action);
  operation = next;
  return next;
}
function keyBytes(value: string) {
  return Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
}
async function binding(value?: string | null): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("residual-push-session-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("state");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("state", value === undefined ? "readonly" : "readwrite");
      const req =
        value === undefined
          ? tx.objectStore("state").get("user")
          : tx.objectStore("state").put(value, "user");
      tx.oncomplete = () => {
        db.close();
        resolve(value === undefined ? (req.result ?? null) : value);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
// Pega e apaga o pedido "abrir esta aba" guardado pelo service worker no toque
// da notificação. Usado porque o iPhone pode abrir o sistema pela página inicial.
export function takeOpenRequest(): Promise<unknown> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const open = indexedDB.open("residual-push-session-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("state");
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("state", "readwrite"),
        store = tx.objectStore("state"),
        req = store.get("open");
      req.onsuccess = () => {
        if (req.result != null) store.delete("open");
      };
      tx.oncomplete = () => {
        db.close();
        resolve(req.result ?? null);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    };
  });
}
// Troca a lista de notificações anotadas pela que está agora na central e devolve
// a anterior. Comparando as duas, o sistema descobre qual foi tocada no iPhone.
export function swapShownNotifications(
  current: ShownNotification[],
): Promise<ShownNotification[] | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const open = indexedDB.open("residual-push-session-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("state");
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("state", "readwrite"),
        store = tx.objectStore("state"),
        req = store.get("shown");
      let before: ShownNotification[] | null = null;
      req.onsuccess = () => {
        before = Array.isArray(req.result) ? (req.result as ShownNotification[]) : null;
        store.put(current.slice(-30), "shown");
      };
      tx.oncomplete = () => {
        db.close();
        resolve(before);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    };
  });
}

// Diagnóstico temporário das notificações: os mesmos registros que o service worker
// anota (últimos 40), para ver no aparelho onde o toque deixa de abrir a aba certa.
export type TraceItem = { at: number; step: string; detail: string; v?: string };
function traceStore(change?: (list: TraceItem[]) => TraceItem[]): Promise<TraceItem[]> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve([]);
    const open = indexedDB.open("residual-push-session-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("state");
    open.onerror = () => resolve([]);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("state", change ? "readwrite" : "readonly"),
        store = tx.objectStore("state"),
        req = store.get("trace");
      let list: TraceItem[] = [];
      req.onsuccess = () => {
        list = Array.isArray(req.result) ? (req.result as TraceItem[]) : [];
        if (change) {
          list = change(list).slice(-40);
          store.put(list, "trace");
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(list);
      };
      tx.onabort = () => {
        db.close();
        resolve([]);
      };
    };
  });
}
export const readTrace = () => traceStore();
export const clearTrace = () => traceStore(() => []);
export const addTrace = (step: string, detail = "") =>
  traceStore((list) => [...list, { at: Date.now(), step, detail: detail.slice(0, 200), v: "app" }]);
async function currentSubscription() {
  return (
    (await (
      await navigator.serviceWorker.getRegistration(base())
    )?.pushManager.getSubscription()) ?? null
  );
}
async function assertUser(userId: string) {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== userId) throw Error("A sessão mudou. Abra o sino novamente.");
}
async function save(sub: PushSubscription, userId: string) {
  await assertUser(userId);
  const data = sub.toJSON();
  const { error } = await (supabase.rpc as any)("register_push_subscription", {
    p_endpoint: data.endpoint,
    p_p256dh: data.keys?.p256dh,
    p_auth: data.keys?.auth,
    p_user_agent: navigator.userAgent,
    p_expected_user: userId,
  });
  if (error) throw Error(error.message);
}
export async function getPushState(userId: string): Promise<PushState> {
  if (isIos() && !isStandalone()) return "needs-install";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const sub = await currentSubscription();
  if (!sub || (await binding()) !== userId) return "off";
  const { data, error } = await (supabase.rpc as any)("has_push_subscription", {
    p_endpoint: sub.endpoint,
  });
  if (error) throw Error("Não foi possível conferir este aparelho.");
  return data ? "on" : "off";
}
export async function enablePush(userId: string) {
  if (!pushSupported()) throw Error("Este aparelho não aceita notificações por aqui.");
  // O pedido precisa ocorrer diretamente no toque, antes de consultar o servidor.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw Error("Permissão de notificação não concedida.");
  return exclusive(async () => {
    await assertUser(userId);
    const old = await binding();
    let sub = await currentSubscription();
    if (sub && old !== userId) {
      await sub.unsubscribe();
      sub = null;
    }
    const reg = await navigator.serviceWorker.register(`${base()}sw.js`);
    await navigator.serviceWorker.ready;
    sub =
      sub ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
      }));
    try {
      await save(sub, userId);
      await binding(userId);
    } catch (error) {
      await sub.unsubscribe().catch(() => false);
      throw error;
    }
  });
}
export async function syncPush(userId: string) {
  if (!pushSupported()) return;
  return exclusive(async () => {
    await assertUser(userId);
    const old = await binding(),
      sub = await currentSubscription();
    if (sub && old !== userId) {
      await sub.unsubscribe();
    }
    await binding(userId);
    if (sub && old === userId && Notification.permission === "granted") await save(sub, userId);
  });
}
export async function disablePush(onlyIfSignedOut = false) {
  if (!pushSupported()) return;
  return exclusive(async () => {
    if (onlyIfSignedOut && (await supabase.auth.getSession()).data.session) return;
    // O worker também consulta esse vínculo antes de exibir qualquer dado.
    const cleared = await binding(null).then(
      () => true,
      () => false,
    );
    const sub = await currentSubscription();
    if (!sub) return;
    const server = (supabase.rpc as any)("unregister_push_subscription", {
      p_endpoint: sub.endpoint,
    });
    const [remote, local] = await Promise.allSettled([
      Promise.race([
        server,
        new Promise((_, reject) => setTimeout(() => reject(Error("Tempo esgotado")), 5000)),
      ]),
      sub.unsubscribe(),
    ]);
    const remoteFailed = remote.status === "rejected" || !!remote.value?.error;
    if (remoteFailed && (local.status === "rejected" || !local.value))
      throw Error(
        cleared
          ? "O vínculo local foi desligado, mas não foi possível remover a inscrição. Tente novamente."
          : "Não foi possível desligar as notificações. Tente novamente.",
      );
  });
}
export async function sendTestPush() {
  const { error } = await (supabase.rpc as any)("request_test_push");
  if (error) throw Error(error.message);
}
