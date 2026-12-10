import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/commercial-summary.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { summarizeCommercial } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);
const contract = (id, client_name, customer_signed_on, residual_signed_on) => ({
  proposal_id: id,
  client_name,
  customer_signed_on,
  residual_signed_on,
});

test("propostas aguardando contam as enviadas, inclusive as de validade vencida, separadas", () => {
  const s = summarizeCommercial(
    ["enviada", "vencida", "rascunho", "aprovada", "recusada"],
    [],
    "2026-12-10",
  );
  assert.equal(s.awaiting, 2);
  assert.equal(s.awaitingExpired, 1);
});

test("contrato fechado no mês é o que tem as duas assinaturas, a última dentro do mês", () => {
  const s = summarizeCommercial(
    [],
    [
      contract("a", "Petrocoque", "2026-12-03", "2026-12-04"),
      contract("b", "Antes", "2026-11-28", "2026-12-01"),
      contract("c", "Mês passado", "2026-11-20", "2026-11-21"),
      contract("d", "Falta Residual", "2026-12-05", null),
      contract("e", "Ano passado", "2025-12-05", "2025-12-06"),
    ],
    "2026-12-10",
  );
  assert.deepEqual(
    s.closedThisMonth.map((c) => [c.proposalId, c.closedOn]),
    [
      ["a", "2026-12-04"],
      ["b", "2026-12-01"],
    ],
  );
});
