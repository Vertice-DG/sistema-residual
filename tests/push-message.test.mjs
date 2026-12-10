import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/push-message.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { readPushMessage, readOpenRequest, tappedNotification } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);
const origin = "https://residual.example";

test("aviso do service worker vira título, texto e caminho dentro do sistema", () => {
  assert.deepEqual(
    readPushMessage(
      {
        type: "residual-push",
        title: "Proposta aceita",
        body: "Petrocoque aprovou a proposta 12/2026",
        url: "https://residual.example/propostas/abc?x=1",
      },
      origin,
    ),
    {
      title: "Proposta aceita",
      body: "Petrocoque aprovou a proposta 12/2026",
      path: "/propostas/abc?x=1",
    },
  );
});
test("mensagens de outro tipo, sem título ou com link externo são ignoradas ou ficam no sistema", () => {
  assert.equal(readPushMessage(null, origin), null);
  assert.equal(readPushMessage({ type: "outra", title: "x" }, origin), null);
  assert.equal(readPushMessage({ type: "residual-push", title: "" }, origin), null);
  assert.equal(
    readPushMessage({ type: "residual-push", title: "A", url: "https://evil.test/x" }, origin).path,
    null,
  );
  assert.equal(
    readPushMessage({ type: "residual-push", title: "A", url: "javascript:alert(1)" }, origin).path,
    null,
  );
});

test("pedido de abertura vale por 2 minutos e só para caminhos do sistema", () => {
  const now = 1_000_000;
  const url = "https://residual.example/contas-a-pagar?status=today";
  assert.equal(
    readOpenRequest({ url, at: now - 5_000 }, now, origin),
    "/contas-a-pagar?status=today",
  );
  assert.equal(
    readOpenRequest({ type: "residual-open", url }, now, origin),
    "/contas-a-pagar?status=today",
  );
  assert.equal(readOpenRequest({ url, at: now - 121_000 }, now, origin), null);
  assert.equal(readOpenRequest({ url, at: now + 60_000 }, now, origin), null);
  assert.equal(readOpenRequest({ url: "https://evil.test/x", at: now }, now, origin), null);
  assert.equal(readOpenRequest({ type: "outra", url }, now, origin), null);
  assert.equal(readOpenRequest(null, now, origin), null);
});

test("notificação que sumiu da central desde a última vez foi a tocada; vale a mais recente", () => {
  const before = [
    { tag: "a", url: "https://residual.example/contas-a-pagar?status=today", at: 100 },
    { tag: "b", url: "https://residual.example/financeiro-propostas?status=overdue", at: 300 },
    { tag: "c", url: "https://residual.example/propostas/x", at: 200 },
  ];
  assert.equal(tappedNotification(before, ["a", "b", "c"]), null);
  assert.equal(tappedNotification(before, ["a", "b"]).tag, "c");
  assert.equal(tappedNotification(before, ["a"]).tag, "b");
  assert.equal(tappedNotification([], []), null);
  assert.equal(tappedNotification(null, ["a"]), null);
});
