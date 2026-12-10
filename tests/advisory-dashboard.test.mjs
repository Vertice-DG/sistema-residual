import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/advisory-dashboard.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const {
  toTons,
  parseCadriDate,
  destinationKey,
  buildDashboard,
  matchesEntryFilter,
  parseEntryFilter,
  validEntryFilter,
  selectableCatalog,
} = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

const TODAY = "2026-12-10";
const catalogItem = (id, cadri, cadri_expiry, annual_limit, residue = id) => ({
  id,
  cadri,
  cadri_expiry,
  ibama: null,
  residue,
  destination: "Nova Ambiental",
  unit: "ton",
  annual_total: null,
  annual_limit,
  balance: null,
});
const entry = (id, catalog_key, month, weight, unit, extra = {}) => ({
  id,
  report_id: "r1",
  month,
  position: 1,
  catalog_key,
  revision: 1,
  source_sheet: null,
  source_row: null,
  imported_fields: null,
  deleted_at: null,
  updated_at: "",
  ...extra,
  fields: {
    date: null,
    cadri: null,
    cadri_expiry: null,
    generator: "Petrocoque",
    mtr: null,
    certificate: null,
    residue: catalog_key ?? "Sem catálogo",
    destination: "Nova Amb",
    weight,
    unit,
    annual_total: null,
    annual_limit: null,
    balance: null,
    ...(extra.fields ?? {}),
  },
});
const report = {
  id: "r1",
  client_id: "c1",
  year: 2026,
  original_path: null,
  source_name: null,
  source_snapshot: null,
  catalog: [
    catalogItem("A", 25002664, "29/04/2026", 200),
    catalogItem("B", 25002664, "29/04/2026", null),
    catalogItem("C", 25002860, "2027-01-20T00:00:00", 20),
  ],
};
const entries = [
  entry("e1", "A", 2, 1500, "kg"),
  entry("e2", "C", 3, 17, "ton", { fields: { destination: "Metalum" } }),
  entry("e3", "C", 3, 1, "ton", { deleted_at: "2026-05-01" }),
  entry("e4", null, 5, 10, null),
];

test("converte pesos para toneladas", () => {
  assert.equal(toTons(1500, "kg"), 1.5);
  assert.equal(toTons(2.45, "ton"), 2.45);
  assert.equal(toTons(2, " T "), 2);
  assert.equal(toTons(5, "litro"), null);
  assert.equal(toTons(5, null), null);
  assert.equal(toTons("-", "kg"), null);
});

test("lê o vencimento do CADRI em texto ou ISO", () => {
  assert.equal(parseCadriDate("31/10/2026"), "2026-10-31");
  assert.equal(parseCadriDate("2029-11-06T00:00:00"), "2029-11-06");
  assert.equal(parseCadriDate("-"), null);
  assert.equal(parseCadriDate(null), null);
});

test("junta destinos escritos de formas diferentes", () => {
  assert.equal(destinationKey("Nova Amb"), destinationKey("Nova Ambiental"));
  assert.notEqual(destinationKey("Metalum"), destinationKey("Metropolitana"));
});

test("monta alertas e totais do painel", () => {
  const d = buildDashboard([{ report, clientName: "Petrocoque", entries }], TODAY);
  const expired = d.alerts.filter((a) => a.kind === "cadri-vencido");
  assert.equal(expired.length, 1);
  assert.deepEqual([...expired[0].catalogKeys].sort(), ["A", "B"]);
  const expiring = d.alerts.filter((a) => a.kind === "cadri-vencendo");
  assert.equal(expiring.length, 1);
  assert.equal(expiring[0].days, 41);
  const limit = d.alerts.filter((a) => a.kind === "limite");
  assert.equal(limit.length, 1);
  assert.deepEqual(limit[0].catalogKeys, ["C"]);
  assert.equal(limit[0].percent, 85);
  assert.equal(d.totalTons, 18.5);
  assert.equal(d.excludedCount, 1);
  assert.equal(d.entryCount, 3);
  assert.equal(d.monthsWithEntries, 3);
  assert.equal(d.months.length, 12);
  assert.equal(d.months[2].tons, 17);
  assert.equal(d.limits[0].catalogKey, "C");
  assert.equal(d.limits[0].used, 17);
  assert.equal(d.destinations.find((x) => x.key === destinationKey("Nova")).label, "Nova Amb");
});

test("painel vazio não quebra", () => {
  const d = buildDashboard([], TODAY);
  assert.equal(d.totalTons, 0);
  assert.equal(d.entryCount, 0);
  assert.equal(d.months.length, 12);
  assert.ok(d.months.every((m) => m.tons === 0 && m.count === 0));
  assert.deepEqual(d.alerts, []);
  assert.deepEqual(d.limits, []);
  assert.deepEqual(d.destinations, []);
  const noCatalog = buildDashboard(
    [{ report: { ...report, catalog: [] }, clientName: "X", entries: [] }],
    TODAY,
  );
  assert.deepEqual(noCatalog.alerts, []);
});

test("filtra lançamentos pelo que foi tocado no painel", () => {
  assert.equal(matchesEntryFilter(entries[1], report, { mes: 3 }, TODAY), true);
  assert.equal(matchesEntryFilter(entries[0], report, { mes: 3 }, TODAY), false);
  assert.equal(matchesEntryFilter(entries[0], report, { destino: "nova" }, TODAY), true);
  assert.equal(matchesEntryFilter(entries[1], report, { destino: "nova" }, TODAY), false);
  assert.equal(matchesEntryFilter(entries[0], report, { alerta: "cadri-vencido" }, TODAY), true);
  assert.equal(matchesEntryFilter(entries[1], report, { alerta: "cadri-vencido" }, TODAY), false);
  assert.equal(matchesEntryFilter(entries[1], report, { residuo: "C" }, TODAY), true);
  assert.equal(matchesEntryFilter(entries[2], report, { mes: 3 }, TODAY), false);
});

test("descarta filtros inválidos vindos da URL", () => {
  assert.deepEqual(parseEntryFilter({ mes: "13", alerta: "x", residuo: "Madeira" }), {
    residuo: "Madeira",
  });
  assert.deepEqual(parseEntryFilter({ mes: "3" }), { mes: 3 });
  assert.deepEqual(parseEntryFilter({ residuo: "", destino: "x".repeat(201) }), {});
});

test("alerta de CADRI usa o vencimento válido mais próximo do grupo", () => {
  const shared = {
    ...report,
    catalog: [
      catalogItem("X", 25002664, "-", null),
      catalogItem("Y", 25002664, "01/11/2026", null),
    ],
  };
  const d = buildDashboard([{ report: shared, clientName: "P", entries: [] }], TODAY);
  assert.equal(d.alerts.length, 1);
  assert.equal(d.alerts[0].kind, "cadri-vencido");
  assert.deepEqual([...d.alerts[0].catalogKeys].sort(), ["X", "Y"]);
  const onX = entry("ex", "X", 1, 1, "ton");
  assert.equal(matchesEntryFilter(onX, shared, { alerta: "cadri-vencido" }, TODAY), true);
});

test("ignora filtros que não existem no relatório", () => {
  assert.deepEqual(validEntryFilter({ residuo: "xyz", mes: 3 }, report, entries), { mes: 3 });
  assert.deepEqual(validEntryFilter({ residuo: "C" }, report, entries), { residuo: "C" });
  assert.deepEqual(validEntryFilter({ destino: "Inexistente" }, report, entries), {});
  assert.deepEqual(validEntryFilter({ destino: "Nova Ambiental" }, report, entries), {
    destino: "Nova Ambiental",
  });
  assert.deepEqual(validEntryFilter({ cadri: "abc" }, report, entries), {});
  assert.deepEqual(validEntryFilter({ cadri: "25.002.860" }, report, entries), {
    cadri: "25.002.860",
  });
});

test("nova retirada não oferece resíduo com CADRI vencido, mas a edição mantém o já escolhido", () => {
  const catalog = [
    catalogItem("antigo", 25002664, "29/04/2026", null),
    catalogItem("vence-hoje", 25002999, "10/12/2026", null),
    catalogItem("novo", 2500000011, "11/06/2030", null),
    catalogItem("sem-cadri", null, null, null),
    catalogItem("data-ruim", 123, "sem data", null),
  ];
  assert.deepEqual(
    selectableCatalog(catalog, TODAY).map((c) => c.id),
    ["vence-hoje", "novo", "sem-cadri", "data-ruim"],
  );
  assert.deepEqual(
    selectableCatalog(catalog, TODAY, "antigo").map((c) => c.id),
    ["antigo", "vence-hoje", "novo", "sem-cadri", "data-ruim"],
  );
});
