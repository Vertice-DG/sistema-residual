import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/proposal-autosave.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { draftQueue, registerDraftFlush, flushDraftBeforeUpdate } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("atualização aguarda inclusive edições durante o primeiro salvamento", async () => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const saved = [];
  const queue = draftQueue(async value => {
    if (value === "A") await first;
    saved.push(value);
  });
  const unregister = registerDraftFlush(() => queue.flush());
  queue.edit("A");
  const reload = flushDraftBeforeUpdate();
  queue.edit("AB");
  queue.edit("ABC");
  assert.deepEqual(saved, []);
  release();
  await reload;
  assert.deepEqual(saved, ["A", "ABC"]);
  unregister();
});

test("falha impede a atualização e permite salvar novamente a edição mais recente", async () => {
  let offline = true;
  const saved = [];
  const queue = draftQueue(async value => {
    if (offline) throw new Error("offline");
    saved.push(value);
  });
  const unregister = registerDraftFlush(() => queue.flush());
  queue.edit("A");
  await assert.rejects(flushDraftBeforeUpdate, /offline/);
  queue.edit("AB");
  offline = false;
  await flushDraftBeforeUpdate();
  assert.deepEqual(saved, ["AB"]);
  unregister();
});
