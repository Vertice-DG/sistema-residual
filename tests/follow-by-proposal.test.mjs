import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/follow-by-proposal.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { suggestedEnd } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

test("vigência de 12 meses termina na véspera do mesmo dia do ano seguinte", () => {
  assert.equal(suggestedEnd("2026-12-23", 12), "2027-12-22");
});

test("fim de mês não estoura para o mês seguinte", () => {
  assert.equal(suggestedEnd("2026-01-31", 1), "2026-02-27");
});

test("sem prazo na proposta, sugere 12 meses", () => {
  assert.equal(suggestedEnd("2026-12-23", null), "2027-12-22");
});
