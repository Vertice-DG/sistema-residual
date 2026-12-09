import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../src/lib/proposal-billing.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { billingLines, executionDays, minimumUnits, orderedPriceItems, freightTotal } = await import(
  "data:text/javascript;base64," + Buffer.from(code).toString("base64")
);
const waste = { description: "Material", unit: "kg", price: 0.6, minimum: "1 tonelada" };
const freight = { description: "Frete", unit: "viagem", price: 650 };
test("calcula mínimos por material e aplica o frete uma vez por alternativa", () => {
  const lines = billingLines({ items: [waste, { ...waste, price: 1 }, freight] });
  assert.deepEqual(
    lines.map((l) => l.total),
    [1250, 1650],
  );
  assert.equal(minimumUnits({ ...waste, minimum: "1.500 kg" }), 1500);
  assert.equal(minimumUnits({ ...waste, minimum: "", unit: "tonelada" }), 1);
  assert.equal(minimumUnits({ ...waste, minimum: "1,5 toneladas", unit: "m³" }), null);
  assert.equal(billingLines({ items: [waste, freight, freight] })[0].total, 1900);
  assert.equal(
    billingLines({ items: [waste, { ...freight, description: "Rota A", freight: true }] })[0].total,
    1250,
  );
});
test("respeita prazo contratado e sinaliza condições livres sem vencimento inequívoco", () => {
  assert.equal(executionDays({ due_days: 10 }), 10);
  assert.equal(
    executionDays({ due_days: 10, payment_terms: "15 dias após a execução do serviço." }),
    15,
  );
  assert.equal(executionDays({ due_days: 10, payment_terms: "10 dias úteis após emissão" }), null);
});

test("frete encerra o grupo inclusive em propostas anteriores", () => {
  const custom = { ...freight, description: "Rota A", freight: true };
  const second = { ...waste, description: "Madeira" };
  const original = [freight, waste, custom, second];
  assert.deepEqual(orderedPriceItems(original), [waste, second, freight, custom]);
  assert.equal(original[0], freight);
});

test("soma fretes distintos com suas quantidades, sem multiplicar o frete por material", () => {
  const delivery = { ...freight, description: "Entrega", freight: true, price: 250, minimum: "2 viagens" };
  const pickup = { ...freight, description: "Retirada", freight: true, price: 350, minimum: "" };
  assert.equal(freightTotal([waste, delivery, pickup]), 850);
  assert.deepEqual(billingLines({ items: [waste, {...waste,price:1},delivery,pickup] }).map(l=>l.total),[1450,1850]);
  assert.equal(freightTotal([]),0);
  assert.equal(freightTotal([{...delivery,price:0},pickup]),350);
  assert.equal(freightTotal([{...delivery,price:.1,minimum:"3 viagens"},{...pickup,price:.2}]),.5);
});
test("frete a combinar ou mínimo indefinido mantém o total pendente de conferência", () => {
  for(const invalid of [{...freight,price:null},{...freight,minimum:"conforme demanda"},{...freight,price:-1}]) {
    assert.equal(freightTotal([freight,invalid]),null);
    assert.equal(billingLines({items:[waste,freight,invalid]})[0].total,null);
  }
});

test("frete do mix vem antes da borra por tambor e só compõe o preço do mix", () => {
  const mix = { ...waste, price: 2.40 };
  const borra = { description: "Borra de tinta", unit: "tambor", minimum: "2 tambores", price: 1800, freightIncluded: true };
  const frete = { ...freight, price: 1750 };
  const items = [mix, borra, frete];
  assert.deepEqual(orderedPriceItems(items), [mix, frete, borra]);
  assert.deepEqual(billingLines({ items }).map(l => l.total), [4150, 3600]);
  assert.equal(billingLines({ items: [borra, { ...frete, price: null }] })[0].total, 3600);
});

test("frete compartilhado no primeiro conjunto e independente no segundo", () => {
  const a = { ...waste, price: 2 };
  const b = { ...a, price: 3 };
  const c = { ...a, price: 4, setId: "segundo" };
  const f2 = { ...freight, price: 100, setId: "segundo" };
  const items = [a, freight, c, f2, b];
  assert.deepEqual(orderedPriceItems(items), [a, b, freight, c, f2]);
  assert.deepEqual(billingLines({ items }).map(l => l.total), [2650, 3650, 4100]);
  assert.equal(billingLines({ items: [a, freight, c] })[1].shipping, 0);
});
