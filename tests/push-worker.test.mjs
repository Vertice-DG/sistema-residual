import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function worker(user = "account-a") {
  const handlers = {},
    shown = [],
    opened = [],
    navigated = [],
    posted = [];
  const stored = { user };
  const self = {
    registration: {
      scope: "https://residual.example/",
      showNotification: async (title, options) => shown.push({ title, ...options }),
    },
    clients: {
      claim: async () => {},
      matchAll: async () => [],
      openWindow: async (url) => opened.push(url),
    },
    skipWaiting: () => {},
    addEventListener: (name, fn) => {
      handlers[name] = fn;
    },
  };
  const indexedDB = {
    open() {
      const open = {};
      queueMicrotask(() => {
        open.result = {
          close() {},
          transaction() {
            const tx = {
              objectStore: () => ({
                get: (key) => {
                  const req = { result: stored[key] };
                  queueMicrotask(() => req.onsuccess?.());
                  return req;
                },
                put: (value, key) => {
                  stored[key] = value;
                },
              }),
            };
            queueMicrotask(() => tx.oncomplete());
            return tx;
          },
        };
        open.onsuccess();
      });
      return open;
    },
  };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self,
    indexedDB,
    URL,
    Date: { now: () => 1_000_000 },
  });
  async function fire(name, data) {
    let completion;
    handlers[name]({
      ...data,
      waitUntil: (p) => {
        completion = p;
      },
    });
    await completion;
  }
  return {
    self,
    shown,
    posted,
    opened,
    navigated,
    fire,
    stored,
    switchUser: (next) => {
      stored.user = next;
    },
  };
}
const payload = {
  user_id: "account-a",
  title: "Contas a receber",
  body: "Vencem hoje",
  url: "/financeiro-propostas?status=today",
  tag: "notice-1",
};

test("push monta texto, ícone, vínculo e atalho dentro da aplicação", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => payload } });
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].title, payload.title);
  assert.equal(w.shown[0].body, payload.body);
  assert.equal(w.shown[0].icon, "https://residual.example/icons/icon-192.png");
  assert.equal(w.shown[0].tag, "notice-1");
  assert.equal(w.shown[0].data.url, "https://residual.example/financeiro-propostas?status=today");
});
test("push não mostra dados depois de sair ou para outra conta", async () => {
  for (const user of [null, "account-b"]) {
    const w = worker(user);
    await w.fire("push", { data: { json: () => payload } });
    assert.equal(w.shown.length, 0);
  }
  const w = worker();
  await w.fire("push", {
    data: {
      json: () => {
        throw Error("invalid");
      },
    },
  });
  assert.equal(w.shown.length, 0);
});
test("links externos e scripts não viram destinos da notificação", async () => {
  for (const url of ["https://evil.example/path", "javascript:alert(1)", "data:text/html,test"]) {
    const w = worker();
    await w.fire("push", { data: { json: () => ({ ...payload, url }) } });
    assert.equal(w.shown[0].data.url, "https://residual.example/");
  }
});
test("toque abre o destino e confere a conta novamente", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => payload } });
  const notification = { close() {}, data: w.shown[0].data };
  await w.fire("notificationclick", { notification });
  assert.deepEqual(w.opened, ["https://residual.example/financeiro-propostas?status=today"]);
  w.switchUser("account-b");
  await w.fire("notificationclick", { notification });
  assert.equal(w.opened.length, 1);
});
function withWindows(w) {
  w.self.clients.matchAll = async () => [
    { url: "https://residual.example/painel", postMessage: (m) => w.posted.push(m) },
    { url: "https://outro.example/", postMessage: (m) => w.posted.push({ foreign: m }) },
  ];
  return w;
}
test("push também avisa a tela aberta do sistema, sem vazar para outra conta", async () => {
  const w = withWindows(worker());
  await w.fire("push", { data: { json: () => payload } });
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)), [
    {
      type: "residual-push",
      title: payload.title,
      body: payload.body,
      url: "https://residual.example/financeiro-propostas?status=today",
    },
  ]);
  const other = withWindows(worker("account-b"));
  await other.fire("push", { data: { json: () => payload } });
  assert.equal(other.posted.length, 0);
});
test("toque guarda o destino, porque o iPhone pode abrir o sistema pela página inicial", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => payload } });
  await w.fire("notificationclick", { notification: { close() {}, data: w.shown[0].data } });
  assert.deepEqual(JSON.parse(JSON.stringify(w.stored.open)), {
    url: "https://residual.example/financeiro-propostas?status=today",
    at: 1_000_000,
  });
});
test("com o sistema aberto, o toque avisa a tela e traz para frente, sem abrir outra janela", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => payload } });
  const focused = [];
  w.self.clients.matchAll = async () => [
    {
      url: "https://residual.example/painel",
      postMessage: (m) => w.posted.push(m),
      focus: async () => focused.push(true),
    },
  ];
  w.posted.length = 0;
  await w.fire("notificationclick", { notification: { close() {}, data: w.shown[0].data } });
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)), [
    { type: "residual-open", url: "https://residual.example/financeiro-propostas?status=today" },
  ]);
  assert.equal(focused.length, 1);
  assert.equal(w.opened.length, 0);
});
test("push anota a notificação mostrada, para descobrir depois qual foi tocada no iPhone", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => payload } });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(w.stored.shown)), [
    {
      tag: "notice-1",
      url: "https://residual.example/financeiro-propostas?status=today",
      at: 1_000_000,
    },
  ]);
});
