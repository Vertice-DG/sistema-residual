import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/advisory.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { emptyFields, formFields, parseAmount, summarizeEntries, previousTotal } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);
const row = (id, month, weight, unit = "kg", extra = {}) => ({
  id,
  month,
  position: 1,
  catalog_key: "type-1",
  fields: {
    residue: "Madeira",
    cadri: "1",
    destination: "Destino",
    weight,
    unit,
    annual_total: weight,
  },
  deleted_at: null,
  ...extra,
});
test("conserva números, campos vazios, zero, hífens e vários MTRs", () => {
  const values = {
    ...emptyFields("Cliente"),
    weight: "0",
    annual_total: "1.234,56",
    annual_limit: "-",
    mtr: "00123  00045\n00067",
  };
  const fields = formFields(values);
  assert.equal(fields.weight, 0);
  assert.equal(fields.annual_total, 1234.56);
  assert.equal(fields.balance, null);
  assert.equal(fields.annual_limit, "-");
  assert.equal(fields.mtr, values.mtr);
  assert.throws(() => parseAmount("2,499,23"));
  assert.throws(() => parseAmount("Infinity"));
});
test("resumo separa unidades e preserva mês vazio e zero informado", () => {
  const input = [row("a", 1, 0), row("b", 2, 1.25), row("c", 2, 2, "ton"), row("d", 3, 100, null)];
  const original = JSON.stringify(input),
    groups = summarizeEntries(input, []);
  assert.equal(groups.length, 3);
  const kg = groups.find((g) => g.unit === "kg");
  assert.equal(kg.months[0], 0);
  assert.equal(kg.months[2], null);
  assert.equal(kg.total, 1.25);
  assert.equal(JSON.stringify(input), original);
});
test("não soma acumulados ou lançamentos excluídos como se fossem novas retiradas", () => {
  const input = [
    row("a", 1, 1, "kg", {
      fields: {
        residue: "A",
        cadri: "1",
        destination: "B",
        weight: 1,
        unit: "kg",
        annual_total: 300,
      },
    }),
    row("b", 2, 99, "kg", { deleted_at: "2026-02-01" }),
  ];
  assert.equal(summarizeEntries(input, [])[0].total, 1);
});
test("continua o último acumulado da mesma categoria e unidade, respeitando a posição", () => {
  const previous = row("a", 10, 5, "kg", {
    fields: { residue: "A", cadri: "1", destination: "B", weight: 5, unit: "kg", annual_total: 80 },
  });
  const editing = row("b", 12, 3);
  const future = row("c", 12, 7, "kg", { position: 2 });
  assert.equal(
    previousTotal([previous, editing, future], "type-1", editing.fields, 12, editing),
    80,
  );
  assert.equal(previousTotal([previous], "type-1", { ...editing.fields, unit: "ton" }, 12), 0);
  assert.equal(
    previousTotal(
      [{ ...previous, fields: { ...previous.fields, annual_total: null } }],
      "type-1",
      editing.fields,
      12,
    ),
    null,
  );
});
test("CADRIs diferentes não compartilham o resumo ou o acumulado", () => {
  const a = row("a", 1, 2, "kg", { catalog_key: "cadri-antigo" }),
    b = row("b", 2, 3, "kg", { catalog_key: "cadri-novo" });
  assert.equal(summarizeEntries([a, b], []).length, 2);
  assert.equal(previousTotal([a], "cadri-novo", b.fields, 12), 0);
});

test("MTR aparece como código, sem ponto de milhar", async () => {
  const { displayCode } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
  assert.equal(displayCode(260010170617), "260010170617");
  assert.equal(displayCode("260010717139  260011057902"), "260010717139  260011057902");
  assert.equal(displayCode(null), "—");
});
