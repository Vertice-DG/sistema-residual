import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
const { outputFiles } = await build({
  stdin: {
    contents:
      'export {measureCharges,receiptState,elapsedDays} from "./src/lib/contract-receipts";export {readBoletoText} from "./src/lib/expense-document";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  write: false,
  platform: "node",
  plugins: [
    {
      name: "pure-functions",
      setup(b) {
        b.onResolve({ filter: /^\.\/(proposals|card-import-pdf)$/ }, ({ path }) => ({
          path,
          external: true,
          sideEffects: false,
        }));
      },
    },
  ],
});
const { measureCharges, receiptState, elapsedDays, readBoletoText } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64")
);
const mix = {
  id: "a",
  label: "Mix",
  set: "A",
  unit: "kg",
  rate: 2.4,
  minimum: 1000,
  freight: false,
};
const freight = {
  id: "f",
  label: "Frete",
  set: "A",
  unit: "viagem",
  rate: 1750,
  minimum: 1,
  freight: true,
};
test("mede a quantidade, respeita o mínimo e cobra um frete por conjunto", () => {
  const rows = [mix, { ...mix, id: "b", minimum: null }, freight];
  assert.deepEqual(
    measureCharges(rows, { a: "350", b: "200" }).map((l) => [l.quantity, l.billed, l.cents]),
    [
      [350, 1000, 240000],
      [200, 200, 48000],
      [1, 1, 175000],
    ],
  );
  assert.deepEqual(
    measureCharges([{ ...mix, included: true }, freight], { a: "1200" }).map((l) => l.cents),
    [288000],
  );
  assert.deepEqual(measureCharges([mix, freight], {}), []);
  assert.throws(() => measureCharges([{ ...mix, rate: null }], { a: "1" }), /a combinar/);
});
test("recebimentos respeitam o dia de vencimento e o registro da baixa", () => {
  const r = { due_on: "2026-12-09", paid_on: null };
  assert.equal(receiptState(r, "2026-12-09"), "A receber");
  assert.equal(receiptState(r, "2026-12-10"), "Em atraso");
  assert.equal(receiptState({ ...r, paid_on: "2026-12-10" }, "2026-12-10"), "Recebido");
  assert.equal(elapsedDays(r.due_on, "2026-12-10"), 1);
});
test("importa só os campos identificados do boleto", () => {
  assert.deepEqual(
    readBoletoText(
      "Beneficiário: Fornecedor de teste\nVencimento: 15/12/2026\nValor do Documento: R$ 1.250,00",
    ),
    { counterparty: "Fornecedor de teste", due_on: "2026-12-15", value: "1.250,00" },
  );
  assert.equal(readBoletoText("Emissão 01/01/2026").due_on, "");
});
