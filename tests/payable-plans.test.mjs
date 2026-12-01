import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const transpile = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const recurrence = url(transpile('../src/lib/finance-recurrence.ts'));
const moduleCode = transpile('../src/lib/payable-plans.ts').replace('"./finance-recurrence"', JSON.stringify(recurrence));
const { payableInstallments, payableWeek, matchesPayableStatus } = await import(url(moduleCode));
test('parcelas conservam o total em centavos, sem parcelas de valor zero', () => {
  const parts = payableInstallments(10000, 3, '2026-01-31');
  assert.deepEqual(parts.map(p => p.amountCents), [3334, 3333, 3333]);
  assert.deepEqual(parts.map(p => p.dueOn), ['2026-01-31', '2026-02-28', '2026-03-31']);
  for (const count of [2, 7, 12, 120]) {
    const p = payableInstallments(1234567, count, '2028-01-31');
    assert.equal(p.reduce((s, x) => s + x.amountCents, 0), 1234567);
    assert.equal(p.length, count);
  }
  assert.equal(payableInstallments(200, 2, '2028-01-31')[1].dueOn, '2028-02-29');
});
test('parcelamento rejeita quantidade, total e data inválidos', () => {
  for (const count of [0, 1, 121, 2.5, NaN]) assert.throws(() => payableInstallments(10000, count, '2026-01-31'));
  for (const value of [0, 1, -1, 1.1, Infinity]) assert.throws(() => payableInstallments(value, 2, '2026-01-31'));
  for (const date of ['', '2026-02-30', '2026-13-01', '2026-1-01']) assert.throws(() => payableInstallments(10000, 2, date));
});
test('semana vai de segunda a domingo, inclusive na virada do mês e do ano', () => {
  assert.deepEqual(payableWeek('2026-12-01'), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(payableWeek('2026-12-06'), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(payableWeek('2027-01-01'), { from: '2026-12-28', to: '2027-01-03' });
});
test('hoje e semana incluem somente pendências nos limites corretos', () => {
  const row = (dueOn, settledOn = null) => ({ dueOn, settledOn });
  assert.equal(matchesPayableStatus(row('2026-12-01'), 'today', '2026-12-01'), true);
  assert.equal(matchesPayableStatus(row('2026-12-01', '2026-12-01'), 'today', '2026-12-01'), false);
  for (const day of ['2026-11-30', '2026-12-01', '2026-12-06']) assert.equal(matchesPayableStatus(row(day), 'week', '2026-12-01'), true);
  for (const day of ['2026-11-29', '2026-12-07', null]) assert.equal(matchesPayableStatus(row(day), 'week', '2026-12-01'), false);
  assert.equal(matchesPayableStatus(row('2026-12-02', '2026-12-01'), 'week', '2026-12-01'), false);
});
