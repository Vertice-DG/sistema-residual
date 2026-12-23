import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/calculation-memory.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { calculateMemory, parseDecimal } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

test("peso em kg: total do resíduo é peso × valor por kg, mais o frete", () => {
  assert.deepEqual(calculateMemory({ weight: 1250, weightUnit: "kg", pricePerKg: 0.85, freight: 350 }), {
    weightKg: 1250,
    residueTotal: 1062.5,
    total: 1412.5,
  });
});

test("peso em toneladas é convertido para kg antes de multiplicar", () => {
  assert.deepEqual(calculateMemory({ weight: 2.5, weightUnit: "t", pricePerKg: 0.4, freight: 0 }), {
    weightKg: 2500,
    residueTotal: 1000,
    total: 1000,
  });
});

test("valores são arredondados em centavos sem erro de ponto flutuante", () => {
  const r = calculateMemory({ weight: 0.333, weightUnit: "t", pricePerKg: 0.1, freight: 0.1 });
  assert.equal(r.weightKg, 333);
  assert.equal(r.residueTotal, 33.3);
  assert.equal(r.total, 33.4);
});

test("campos ainda vazios não geram número inválido", () => {
  assert.deepEqual(calculateMemory({ weight: null, weightUnit: "kg", pricePerKg: null, freight: null }), {
    weightKg: 0,
    residueTotal: 0,
    total: 0,
  });
});

test("parseDecimal aceita vírgula e milhar no formato brasileiro", () => {
  assert.equal(parseDecimal("1.234,56"), 1234.56);
  assert.equal(parseDecimal("0,85"), 0.85);
  assert.equal(parseDecimal("12.5"), 12.5);
  assert.equal(parseDecimal("R$ 350"), 350);
  assert.equal(parseDecimal(""), null);
  assert.equal(parseDecimal("abc"), null);
  assert.equal(parseDecimal("-3"), null);
});

const { monthlyStatement, monthLabel } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);
const mem = (id, client_id, performed_on, weight_kg, values) => ({ id, client_id, performed_on, weight_kg, created_at: performed_on + "T10:00:00Z", values });

test("extrato do mês: só o cliente e o mês pedidos, em ordem de data, com totais", () => {
  const s = monthlyStatement(
    [
      mem("a", "c1", "2026-12-20", 1000, { price_per_kg: 0.5, freight: 100, residue_total: 500, total: 600 }),
      mem("b", "c1", "2026-12-05", 250, { price_per_kg: 1, freight: 0, residue_total: 250, total: 250 }),
      mem("c", "c1", "2026-12-10", 300, null),
      mem("d", "c2", "2026-12-07", 999, { price_per_kg: 1, freight: 0, residue_total: 999, total: 999 }),
      mem("e", "c1", "2026-11-30", 999, { price_per_kg: 1, freight: 0, residue_total: 999, total: 999 }),
    ],
    "c1",
    "2026-12",
  );
  assert.deepEqual(s.rows.map((r) => r.id), ["b", "a"]);
  assert.equal(s.pending, 1);
  assert.deepEqual(s.totals, { weightKg: 1250, residueTotal: 750, freight: 100, total: 850 });
});

test("nome do mês por extenso", () => {
  assert.equal(monthLabel("2026-12"), "dezembro de 2026");
  assert.equal(monthLabel("2027-03"), "março de 2027");
});
