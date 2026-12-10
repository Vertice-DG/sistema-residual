import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { reports, exports, template } from "./helpers/load-advisory-reports.mjs";
const { deriveReports, settingsFor, blankClassification } = reports;
const report = {
  id: "report-a",
  year: 2026,
  catalog: [
    { id: "wood", residue: "Madeira", destination: "Destino A", unit: "kg", annual_limit: 30000 },
  ],
};
const settings = {
  company: "Cliente exemplo",
  address: "Endereço exemplo",
  city: "Município",
  cetesb: "Cadastro exemplo",
  classifications: [
    {
      ...blankClassification("wood", "Madeira"),
      waste_code: "-",
      waste_class: "IIB",
      physical_state: "S",
      destination_code: "-",
      packaging: "A granel",
      treatment: "Reciclagem",
    },
  ],
};
const entry = (id, month, weight, unit = "kg", extra = {}) => ({
  id,
  report_id: report.id,
  month,
  catalog_key: "wood",
  deleted_at: null,
  fields: {
    date: `01/${String(month).padStart(2, "0")}/2026`,
    weight,
    unit,
    residue: "Madeira",
    destination: "Destino A",
    cadri: "001",
    cadri_expiry: "31/12/2026",
    annual_limit: 30000,
    annual_total: 999999,
    mtr: "000123",
    certificate: "0009",
  },
  ...extra,
});
test("soma retiradas, preserva os originais e separa quantidade sem unidade", () => {
  const rows = [entry("a", 1, 3000, null), entry("b", 2, 29000), entry("c", 2, 0)];
  const before = JSON.stringify(rows);
  const data = deriveReports(report, rows, settings, { from: 1, to: 2 });
  assert.equal(data.tonnes, 29);
  assert.equal(data.rows.length, 2);
  assert.equal(data.incomplete, true);
  assert.equal(data.rows.find((r) => r.tonnes === null).originalAmount, 3000);
  assert.equal(data.sustainability[0].rows.length, 2);
  assert.match(data.issues.join(" "), /unidade não informada/);
  assert.equal(JSON.stringify(rows), before);
});
test("2,9 kg continuam kg e são 0,0029 t, sem copiar o acumulado", () => {
  const r = { ...report, catalog: [{ ...report.catalog[0], unit: "ton" }] };
  const data = deriveReports(r, [entry("a", 1, 2.9)], settings, { from: 1, to: 1 });
  assert.equal(data.tonnes, 0.0029);
  assert.match(data.issues.join(" "), /difere do cadastro/);
});
test("filtra mês, excluídos e outros clientes; dezembro novo passa a compor o relatório", () => {
  const rows = [
    entry("a", 1, 1000),
    entry("b", 12, 2500),
    entry("c", 12, 5000, "kg", { deleted_at: "2026-12-01" }),
    entry("d", 1, 9000, "kg", { report_id: "outro" }),
  ];
  assert.equal(deriveReports(report, rows, settings, { from: 1, to: 11 }).tonnes, 1);
  assert.equal(deriveReports(report, rows, settings, { from: 1, to: 12 }).tonnes, 3.5);
  assert.throws(() => deriveReports(report, rows, settings, { from: 12, to: 1 }));
});
test("inventário separa CADRIs e sustentabilidade consolida sem duplicar", () => {
  const a = entry("a", 1, 1000),
    b = entry("b", 2, 2000);
  b.fields.cadri = "002";
  const d = deriveReports(report, [a, b], settings, { from: 1, to: 2 });
  assert.equal(d.rows.length, 2);
  assert.equal(d.sustainability[0].rows.length, 1);
  assert.equal(d.sustainability[0].tonnes, 3);
});
test("resíduo sem classificação permanece no relatório e zero informado não vira ausência", () => {
  const d = deriveReports(
    report,
    [entry("a", 1, 0)],
    { ...settings, classifications: [] },
    { from: 1, to: 2 },
  );
  assert.equal(d.rows[0].tonnes, 0);
  assert.equal(d.sustainability[0].treatment, "Não classificado");
  assert.deepEqual(d.missingMonths, [2]);
  assert.match(d.issues.join(" "), /classe/);
  assert.equal(
    settingsFor(report, "Cliente", [entry("b", 1, 5, "kg", { catalog_key: null })]).classifications
      .length,
    2,
  );
});
test("Excel preserva códigos, texto literal e fórmulas ligadas à base; não incorpora totais do modelo antigo", async () => {
  const rows = [entry("a", 1, 2.9), entry("b", 1, 3000, null)];
  for (const model of ["inventory", "sustainability"]) {
    const bytes = await exports.buildAdvisoryWorkbook(
      template,
      model,
      report,
      rows,
      { ...settings, company: '=HYPERLINK("https://example.invalid")' },
      { from: 1, to: 1 },
      "2026-12-10",
    );
    const z = await JSZip.loadAsync(bytes);
    const output = await z.file("xl/worksheets/sheet1.xml").async("string"),
      base = await z.file("xl/worksheets/sheet3.xml").async("string"),
      wb = await z.file("xl/workbook.xml").async("string");
    assert.match(output, /<f>&apos;Base de cálculo&apos;!N5<\/f><v>0.0029<\/v>/);
    assert.match(output, /3.000 \(sem unidade\)/);
    assert.match(output, /TOTAL PARCIAL/);
    assert.match(output, /<c[^>]+s="5" t="inlineStr"/);
    assert.match(output, /t="inlineStr"><is><t[^>]*>=HYPERLINK/);
    assert.match(base, />000123<\/t>/);
    assert.match(base, /<f>I5\*O5<\/f>/);
    assert.match(base, />3000<\/v>/);
    assert.match(wb, /name="Conferência"/);
    assert.match(wb, /calcMode="autoNoTable"/);
    assert.doesNotMatch(output, /2025/);
  }
});
