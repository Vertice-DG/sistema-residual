// Sem cache de telas ou dados. Somente instalação e notificações Web Push.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
function appUrl(path) {
  const scope = new URL(self.registration.scope);
  try {
    const url = new URL(String(path || "").replace(/^\/+/, ""), scope);
    return url.origin === scope.origin && url.pathname.startsWith(scope.pathname)
      ? url.href
      : scope.href;
  } catch {
    return scope.href;
  }
}
// Lê (ou grava, quando `value` é informado) um valor no armazenamento do aparelho.
function deviceState(key, value) {
  return new Promise((resolve) => {
    const open = indexedDB.open("residual-push-session-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("state");
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("state", value === undefined ? "readonly" : "readwrite"),
        store = tx.objectStore("state"),
        req = value === undefined ? store.get(key) : store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(value === undefined ? (req.result ?? null) : value);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    };
  });
}
const activeUser = () => deviceState("user");

// Lê e regrava uma lista do aparelho numa única operação. Nunca interrompe o fluxo.
function changeList(key, change) {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open("residual-push-session-v1", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("state");
      open.onerror = () => resolve();
      open.onsuccess = () => {
        const db = open.result,
          tx = db.transaction("state", "readwrite"),
          store = tx.objectStore("state"),
          req = store.get(key);
        req.onsuccess = () => store.put(change(Array.isArray(req.result) ? req.result : []), key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      };
    } catch {
      resolve();
    }
  });
}
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data;
      try {
        data = event.data?.json();
      } catch {
        return;
      }
      // Um aparelho compartilhado não exibe dados da conta anterior após a saída.
      if (!data?.user_id || data.user_id !== (await activeUser())) return;
      const title = String(data.title || "Residual").slice(0, 150),
        body = String(data.body || "").slice(0, 500),
        url = appUrl(data.url),
        tag = String(data.tag || "residual");
      // Sempre exibe pelo sistema: o iPhone cancela a inscrição de quem recebe push sem aviso.
      await self.registration.showNotification(title, {
        body,
        icon: appUrl("icons/icon-192.png"),
        tag,
        data: { url, user_id: data.user_id },
      });
      // No iPhone o toque não chega aqui; o sistema descobre qual foi tocada vendo
      // qual destas saiu da central de notificações.
      await changeList("shown", (list) => [...list, { tag, url, at: Date.now() }].slice(-30));
      // Com o sistema aberto na tela, o celular pode não mostrar o banner; a própria tela avisa.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows)
        if (w.url.startsWith(self.registration.scope))
          w.postMessage({ type: "residual-push", title, body, url });
    })(),
  );
});
// No Android o toque chega aqui. No iPhone não chega: lá o sistema descobre a
// notificação tocada pela central (veja "shown" acima).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      if (event.notification.data?.user_id !== (await activeUser())) return;
      const target = appUrl(event.notification.data?.url);
      // O sistema lê este pedido ao abrir ou voltar para a tela e vai para a aba certa.
      await deviceState("open", { url: target, at: Date.now() });
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const current = windows.find((w) => w.url.startsWith(self.registration.scope));
      try {
        if (current) {
          current.postMessage({ type: "residual-open", url: target });
          await current.focus();
        } else await self.clients.openWindow(target);
      } catch {
        // O pedido guardado acima ainda leva à aba certa quando o sistema aparecer.
      }
    })(),
  );
});
