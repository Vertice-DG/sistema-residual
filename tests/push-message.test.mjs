import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/push-message.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { readPushMessage } = await import(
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
