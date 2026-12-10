import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

async function load(name) {
  const code = ts.transpileModule(
    readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}
const { financeToday, dueAlertBucket, summarizeDueAlerts, receiptDueRow, dueAlertFocus } =
  await load("finance-alerts");
const { aggregateCardInvoices } = await load("credit-cards");
const row = (dueOn, extras = {}) => ({ dueOn, settledOn: null, amountCents: 125000, ...extras });

test("separa atrasadas, hoje e os sete dias seguintes, inclusive entre meses e anos", () => {
  const today = "2026-12-29";
  assert.equal(dueAlertBucket(row("2026-01-01"), today), "overdue");
  assert.equal(dueAlertBucket(row(today), today), "today");
  assert.equal(dueAlertBucket(row("2026-12-30"), today), "upcoming");
  assert.equal(dueAlertBucket(row("2027-01-05"), today), "upcoming");
  assert.equal(dueAlertBucket(row("2027-01-06"), today), null);
  assert.equal(dueAlertBucket(row("2028-03-01"), "2028-02-23"), "upcoming");
});

test("não avisa contas baixadas, provisórias, sem vencimento válido ou sem saldo", () => {
  for (const r of [
    row(null),
    row(""),
    row("2026-02-30"),
    row("inválido"),
    row("2026-12-10", { settledOn: "2026-12-09" }),
    row("2026-12-10", { provisional: true }),
    row("2026-12-10", { amountCents: 0 }),
    row("2026-12-10", { amountCents: NaN }),
    row("2026-12-10", { paidCents: 125000 }),
  ]) {
    assert.equal(dueAlertBucket(r, "2026-12-10"), null);
  }
});

test("baixa de receita retira seu aviso e reabertura o restaura, sem contar contratos não faturados", () => {
  const receipt = { due_on: "2026-12-10", paid_on: null, amount_cents: 12345 };
  assert.deepEqual(summarizeDueAlerts([receiptDueRow(receipt)], "2026-12-10").today, {
    count: 1,
    cents: 12345,
  });
  assert.equal(
    summarizeDueAlerts([receiptDueRow({ ...receipt, paid_on: "2026-12-10" })], "2026-12-10").today
      .count,
    0,
  );
  assert.equal(summarizeDueAlerts([receiptDueRow(receipt)], "2026-12-11").overdue.count, 1);
  assert.equal(summarizeDueAlerts([], "2026-12-10").today.count, 0);
});

test("cartão conta uma fatura com saldo restante, excluindo parcelas pagas e excluídas", () => {
  const account = (id, amount_cents, extra = {}) => ({
    id,
    amount_cents,
    kind: "payable",
    credit_card_id: "card",
    invoice_month: "2026-12-01",
    due_on: "2026-12-10",
    settled_on: null,
    deleted_at: null,
    ...extra,
  });
  const items = [
    account("1", 10000),
    account("2", 5000, { settled_on: "2026-12-09" }),
    account("3", 99000, { deleted_at: "now" }),
  ];
  const summary = summarizeDueAlerts(aggregateCardInvoices(items, []), "2026-12-10");
  assert.deepEqual(summary.today, { count: 1, cents: 10000 });
  items[0].settled_on = "2026-12-10";
  assert.equal(summarizeDueAlerts(aggregateCardInvoices(items, []), "2026-12-10").today.count, 0);
});

test("datas de vencimento usam o dia de São Paulo e mudam à meia-noite local", () => {
  assert.equal(financeToday(new Date("2026-12-11T02:59:59Z")), "2026-12-10");
  assert.equal(financeToday(new Date("2026-12-11T03:00:00Z")), "2026-12-11");
  assert.equal(
    dueAlertBucket(row("2026-12-10"), financeToday(new Date("2026-12-11T03:00:00Z"))),
    "overdue",
  );
});

test("atalhos aceitam somente os três filtros de aviso", () => {
  for (const focus of ["overdue", "today", "upcoming"]) assert.equal(dueAlertFocus(focus), focus);
  for (const focus of ["all", "settled", "unknown", null, {}])
    assert.equal(dueAlertFocus(focus), undefined);
});

test("agrupa por cliente o que está em atraso para receber", async () => {
  const { receivablesByClient } = await load("finance-alerts");
  const row = (client_name, due_on, amount_cents, paid_on = null) => ({
    client_name,
    due_on,
    amount_cents,
    paid_on,
  });
  const rows = [
    row("Petrocoque", "2026-11-10", 500000),
    row("Petrocoque", "2026-12-01", 300000),
    row("Cliente X", "2026-12-05", 900000),
    row("Cliente X", "2026-11-01", 100000, "2026-11-02"),
    row("Cliente Y", "2026-12-12", 200000),
    row("Cliente Z", "2026-12-10", 50000),
  ];
  assert.deepEqual(receivablesByClient(rows, "2026-12-10"), [
    { client: "Cliente X", count: 1, cents: 900000 },
    { client: "Petrocoque", count: 2, cents: 800000 },
  ]);
  assert.deepEqual(receivablesByClient([], "2026-12-10"), []);
});
