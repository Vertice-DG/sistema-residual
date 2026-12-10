import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/advisory-workbook.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const { formatSheetCell, analyzeSheet, groupSheets } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

const cell = (value, format = "General", type) => ({
  value,
  format,
  type: type ?? (typeof value === "number" ? "n" : "s"),
});

test("respeita o formato numérico do Excel", () => {
  // MTR com formato "0": número inteiro, sem ponto de milhar.
  assert.equal(formatSheetCell(cell(260010909413, "0")), "260010909413");
  // CADRI em "General" continua sem agrupamento, como o Excel mostra.
  assert.equal(formatSheetCell(cell(25002715)), "25002715");
  assert.equal(formatSheetCell(cell(2.57)), "2,57");
  assert.equal(formatSheetCell(cell(30, "#,##0.0")), "30,0");
  assert.equal(formatSheetCell(cell(3500, "#,##0")), "3.500");
  assert.equal(formatSheetCell(cell(124.1, "#,##0.00")), "124,10");
  assert.equal(formatSheetCell(cell(0.01, "0.000")), "0,010");
  assert.equal(formatSheetCell(cell(0.25, "0%")), "25%");
});

test("datas e textos aparecem como na planilha", () => {
  assert.equal(formatSheetCell(cell("2026-01-12T00:00:00", "mm-dd-yy", "d")), "12/01/2026");
  assert.equal(formatSheetCell(cell("01 à 31/01/2026", "mm-dd-yy")), "01 à 31/01/2026");
  assert.equal(formatSheetCell(cell("-", "#,##0")), "-");
  assert.equal(formatSheetCell(undefined), "");
});

test("identifica título, cabeçalho, linhas de dados e alinhamento por coluna", () => {
  const sheet = {
    name: "Março",
    rows: 7,
    columns: 4,
    state: "visible",
    merges: ["A1:D1"],
    cells: {
      A1: cell("RELATÓRIO DE RETIRADA DE RESÍDUOS"),
      A2: cell("MARÇO - 2026", "mmm-yy"),
      A3: cell("DATA"),
      B3: cell("MTR"),
      C3: cell("RESÍDUO"),
      D3: cell("PESO"),
      A4: cell("2026-03-20T00:00:00", "mm-dd-yy", "d"),
      B4: cell(260010909413, "0"),
      C4: cell("Tijolo"),
      D4: cell(37.19, "#,##0.00"),
      A5: cell("01 à 31/03/2026"),
      B5: cell("260010717139  260011057902", "0"),
      C5: cell("Papel"),
      D5: cell("-", "#,##0.00"),
      A6: cell("2026-03-23T00:00:00", "mm-dd-yy", "d"),
      B6: cell(260010716705, "0"),
      C6: cell("Borra"),
      D6: cell(2, "#,##0.00"),
      A7: cell("TOTAL"),
      D7: cell(39.19, "#,##0.00"),
    },
  };
  const { rowKind, columnAlign } = analyzeSheet(sheet);
  assert.equal(rowKind[1], "title");
  assert.equal(rowKind[2], "title");
  assert.equal(rowKind[3], "header");
  assert.equal(rowKind[4], "data");
  assert.equal(rowKind[7], "total");
  // Identificadores longos (MTR) ficam à esquerda; quantidades à direita.
  assert.equal(columnAlign[2], "left");
  assert.equal(columnAlign[4], "right");
  assert.equal(columnAlign[1], "left");
});

test("agrupa as abas em meses, resumos e outras", () => {
  const sheets = ["Janeiro", "Fevereiro", "Resumo mensal", "Resumo geral", "Planilha1"].map(
    (name) => ({
      name,
      state: "visible",
      rows: 1,
      columns: 1,
      merges: [],
      cells: name === "Planilha1" ? {} : { A1: cell("x") },
    }),
  );
  const groups = groupSheets(sheets);
  assert.deepEqual(
    groups.map((g) => [g.key, g.sheets.map((s) => s.name)]),
    [
      ["summary", ["Resumo mensal", "Resumo geral"]],
      ["months", ["Janeiro", "Fevereiro"]],
      ["other", ["Planilha1"]],
    ],
  );
});
