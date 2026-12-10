import fs from "node:fs";
import ts from "typescript";
const root = new URL("../../", import.meta.url);
const source = (name, replacements = {}) => {
  let code = ts.transpileModule(fs.readFileSync(new URL(`src/lib/${name}.ts`, root), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [name, url] of Object.entries(replacements))
    code = code.replaceAll(`"${name}"`, JSON.stringify(url));
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
};
const advisory = source("advisory");
const derived = source("advisory-derived-reports");
export const reports = await import(derived);
export const exports = await import(
  source("advisory-report-export", {
    "./advisory": advisory,
    "./advisory-derived-reports": derived,
    jszip: new URL("node_modules/jszip/lib/index.js", root).href,
  })
);
export const template = fs.readFileSync(new URL("src/assets/reports/advisory-template.xlsx", root));
