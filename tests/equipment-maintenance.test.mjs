import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const load = async (path) =>
  import(
    `data:text/javascript;base64,${Buffer.from(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText).toString("base64")}`
  );
const m = await load("../src/lib/equipment-maintenance.ts");
const push = await load("../supabase/functions/send-push/security.ts");
const vehicle = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "equipment",
  name: "Veículo de teste",
  kind: "Veículo",
  active: true,
};
test("óleo é a primeira sugestão de veículos, sem inventar periodicidade", () => {
  const list = m.maintenanceSuggestions(vehicle);
  assert.match(list[0].name, /óleo e filtro/);
  assert.equal(list[0].interval_km, undefined);
  assert.ok(list.some((p) => /hidráulico/.test(p.name)));
  assert.ok(
    m
      .maintenanceSuggestions({ ...vehicle, type: "dumpster" })
      .every((p) => !p.name.includes("motor")),
  );
});
test("cada unidade física mantém seus planos e pendências mais urgentes", () => {
  const plans = [
    {
      id: "a",
      equipment_id: vehicle.id,
      status: "ok",
      name: "A",
      active: true,
      asset_active: true,
    },
    {
      id: "b",
      dumpster_id: vehicle.id,
      status: "overdue",
      name: "B",
      active: true,
      asset_active: true,
    },
    {
      id: "c",
      equipment_id: vehicle.id,
      status: "overdue",
      name: "C",
      active: true,
      asset_active: true,
    },
  ];
  const rows = m.plansForAsset(plans, vehicle);
  assert.equal(rows.length, 2);
  assert.equal(m.sortMaintenancePlans(rows)[0].id, "c");
  assert.equal(m.maintenanceSummary(rows).label, "1 manutenção pendente");
  assert.equal(m.maintenanceSummary([]).label, "Configurar preventivo");
});
test("resumo nunca marca em dia um plano sem referência ou leitura", () => {
  for (const status of ["unconfigured", "needs_reading"]) {
    assert.notEqual(
      m.maintenanceSummary([{ status, active: true, asset_active: true, name: "Óleo" }]).label,
      "Em dia",
    );
  }
});
test("limites por data, km e horas são mostrados juntos", () => {
  const lines = m.maintenanceDueText({
    due_on: "2026-12-20",
    due_km: 15000,
    remaining_km: 800,
    due_hours: 2000,
    remaining_hours: -12,
  });
  assert.equal(lines.length, 3);
  assert.match(lines[0], /20\/12\/2026/);
  assert.match(lines[1], /faltam 800 km/);
  assert.match(lines[2], /atingido há 12 h/);
});
test("números vazios são ausência, zero é leitura válida e inválidos são rejeitados", () => {
  assert.equal(m.optionalMaintenanceNumber("", "x"), null);
  assert.equal(m.optionalMaintenanceNumber("0", "x"), 0);
  assert.equal(m.optionalMaintenanceNumber("1,5", "x"), 1.5);
  for (const s of ["NaN", "Infinity", "-1", "abc"])
    assert.throws(() => m.optionalMaintenanceNumber(s, "x"));
  assert.throws(() => m.optionalMaintenanceNumber("1.5", "dias", true));
});
test("anexos: limita tamanho e impede HTML ou tipo disfarçado", () => {
  assert.equal(
    m.maintenanceFileExtension({ name: "nota.pdf", size: 1024, type: "application/pdf" }),
    "pdf",
  );
  assert.equal(m.maintenanceFileExtension({ name: "foto.HEIC", size: 1024, type: "" }), "heic");
  for (const file of [
    { name: "x.html", size: 50, type: "text/html" },
    { name: "x.pdf", size: 50, type: "text/html" },
    { name: "x.pdf", size: 0, type: "application/pdf" },
    { name: "x.pdf", size: 16 * 1024 * 1024, type: "application/pdf" },
  ])
    assert.throws(() => m.maintenanceFileExtension(file));
});
test("aviso no celular abre o preventivo correto sem aceitar caminhos externos", () => {
  assert.equal(
    push.pathFor({
      type: "equipment_maintenance",
      task_id: null,
      metadata: { equipment_id: vehicle.id },
    }),
    `/equipamentos?aba=veiculos&manutencao=${vehicle.id}`,
  );
  assert.equal(
    push.pathFor({
      type: "equipment_maintenance",
      task_id: null,
      metadata: { dumpster_id: vehicle.id },
    }),
    `/equipamentos?manutencao=${vehicle.id}`,
  );
  assert.equal(
    push.pathFor({
      type: "equipment_maintenance",
      task_id: null,
      metadata: { equipment_id: "../auth?x=https://evil.test" },
    }),
    "/equipamentos",
  );
});
