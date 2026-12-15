import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source = (name, replacements = {}) => {
  let code = ts.transpileModule(
    fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  for (const [from, to] of Object.entries(replacements))
    code = code.replaceAll(JSON.stringify(from), JSON.stringify(to));
  return "data:text/javascript;base64," + Buffer.from(code).toString("base64");
};
const stub =
  "data:text/javascript," +
  encodeURIComponent(
    'export const supabase={}; export function useQuery(){throw Error("Unexpected query")} export function table(){throw Error("Unexpected database call")} export const isMissingTable=()=>false;',
  );
const proposalsUrl = source("proposals", {
  "@/integrations/supabase/client": stub,
  "@tanstack/react-query": stub,
  "@/lib/company": stub,
});
const { defaultContent, destinationPackageContent, TEMPLATES } = await import(proposalsUrl);
const {
  proposalDocument,
  numberedProposalDocument,
  editProposalText,
  resetProposalText,
  proposalText,
  proposalClosing,
} = await import(
  source("proposal-document", {
    "./proposals": proposalsUrl,
    "./waste-proposal-scope": source("waste-proposal-scope"),
    "./proposal-billing": source("proposal-billing"),
  })
);
const fixture = (template = "residuos_cacamba") => ({
  template,
  number: 999,
  year: 2026,
  issued_on: "2026-12-15",
  validity_days: 30,
  subject: "Locação de caminhão",
  client_name: "Cliente de teste",
  content: defaultContent(template),
});
const text = (p, id) => proposalDocument(p).find((b) => "text" in b && b.text.id === id)?.text;

test("todos os modelos têm textos identificados sem colisões e mantêm os padrões antigos", () => {
  for (const template of Object.keys(TEMPLATES)) {
    const p = fixture(template);
    const blocks = proposalDocument(p);
    const ids = blocks.flatMap((b) => ("text" in b ? [b.text.id] : []));
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes("validity"));
    assert.ok(blocks.some((b) => b.kind === "table" || b.kind === "investment"));
    if (template !== "assessoria")
      assert.equal(
        text(p, "waste.commercial.introduction").value,
        "Custo de locação, destinação e frete por coleta.",
      );
  }
});
test("edição solicitada no áudio persiste por proposta, sem alterar preços, outras propostas ou o modelo", () => {
  const p = fixture(),
    other = fixture();
  const before = structuredClone(p);
  const prices = structuredClone(p.content.groups);
  const modified = editProposalText(
    p,
    text(p, "waste.commercial.introduction"),
    "Custo de locação do caminhão hidrovácuo e frete.",
  );
  const restored = JSON.parse(JSON.stringify(modified));
  assert.equal(
    text(restored, "waste.commercial.introduction").value,
    "Custo de locação do caminhão hidrovácuo e frete.",
  );
  assert.deepEqual(restored.content.groups, prices);
  assert.deepEqual(p, before);
  assert.equal(
    text(other, "waste.commercial.introduction").value,
    text(p, "waste.commercial.introduction").value,
  );
});
test("apagar remove o trecho, e restaurar afeta somente aquele trecho", () => {
  let p = fixture();
  p = editProposalText(p, text(p, "waste.scope.introduction"), "Escopo específico");
  p = editProposalText(p, text(p, "waste.commercial.introduction"), "");
  assert.equal(text(p, "waste.commercial.introduction").value, "");
  p = resetProposalText(p, "waste.commercial.introduction");
  assert.ok(text(p, "waste.commercial.introduction").value.includes("destinação"));
  assert.equal(text(p, "waste.scope.introduction").value, "Escopo específico");
});
test("equipamentos e pagamento continuam ligados aos campos e ao prazo de faturamento", async () => {
  const { executionDays } = await import(source("proposal-billing"));
  let p = fixture();
  p = editProposalText(p, text(p, "waste.equipment"), "Caminhão hidrovácuo ");
  p = editProposalText(
    p,
    text(p, "waste.payment"),
    "Vencimento em 20 dias após a execução do serviço.",
  );
  assert.equal(p.content.equipment, "Caminhão hidrovácuo ");
  assert.equal(text(p, "waste.equipment").value, p.content.equipment);
  assert.equal(executionDays(p.content), 20);
  assert.equal(p.content.text_overrides, undefined);
});
test("assessoria edita o mesmo escopo e os mesmos entregáveis do formulário", () => {
  let p = fixture("assessoria");
  const id = p.content.scope[0].id;
  p = editProposalText(p, text(p, `consulting.scope.${id}.body`), "Escopo ajustado ");
  assert.equal(p.content.scope[0].text, "Escopo ajustado ");
  p = editProposalText(p, text(p, "consulting.deliverables"), "Relatório\nIndicadores");
  assert.deepEqual(p.content.deliverables, ["Relatório", "Indicadores"]);
});
test("textos não personalizados acompanham os dados; copiar uma proposta mantém alterações sem compartilhar referências", () => {
  let p = fixture();
  p = editProposalText(p, text(p, "waste.introduction"), "Somente locação e frete.");
  const copy = structuredClone(p);
  copy.number = 1000;
  copy.validity_days = 15;
  assert.equal(text(copy, "waste.introduction").value, "Somente locação e frete.");
  assert.ok(text(copy, "validity").value.includes("15 dias"));
  assert.ok(proposalClosing(copy).acceptance.value.includes("1000/26"));
  copy.content.text_overrides["waste.introduction"] = "Outro texto";
  assert.equal(text(p, "waste.introduction").value, "Somente locação e frete.");
});
test("numeração segue a ordem com título removido, e os demais modos de cobrança geram seu documento", () => {
  let p = fixture();
  p = editProposalText(p, text(p, "waste.scope.2.title"), "");
  const blocks = numberedProposalDocument(p);
  assert.equal(
    blocks.find((b) => "text" in b && b.text.id === "waste.scope.3.title").number,
    "1.3",
  );
  for (const charge_mode of ["standby", "combined"]) {
    const q = fixture();
    q.content.charge_mode = charge_mode;
    assert.ok(
      proposalDocument(q).some((b) => b.kind === "table" && b.id === "waste.standby.table"),
    );
  }
  const q = fixture();
  q.content = destinationPackageContent();
  assert.ok(
    proposalDocument(q).some((b) => b.kind === "table" && b.id === "waste.destination.table"),
  );
});
test("HTML é armazenado como texto; não há conteúdo executável nem alteração de outros dados", () => {
  const p = fixture();
  const next = editProposalText(
    p,
    proposalText(p, "greeting", "Prezados,"),
    "<img src=x onerror=alert(1)>",
  );
  assert.equal(proposalClosing(next).greeting.value, "<img src=x onerror=alert(1)>");
  assert.equal(next.client_name, p.client_name);
});
