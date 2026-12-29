import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMonth } from '../src/utils/monthSummary.js';
import { buildMonthlyPdf } from '../src/utils/monthlyReport.js';
import { readFileSync } from 'node:fs';

const selectedMonth = new Date(2026, 11, 1);
const entries = [
  ['2026-11-30', 'Mercado', 200],
  ['2026-12-01', 'Almoço', 12.10],
  ['2026-12-31', 'Jantar', 13.20],
  ['2026-12-15', 'Gasolina', 20],
  ['2026-12-16', '', 1],
  ['2026-12-16', 'Uber', 100, 'income'],
  ['2027-01-01', 'Farmácia', 50],
].map(([date, description, amount, type = 'expense']) => ({ date, description, amount, type }));

test('categorias do mês excluem ganhos e datas fora do período', () => {
  const month = summarizeMonth(selectedMonth, entries);
  assert.deepEqual(month.categories, [['Alimentação', 2530], ['Transporte', 2000], ['Outros', 100]]);
  assert.equal(month.totals.expense, 4630);
  assert.equal(month.expenses.length, 4);
  assert.deepEqual(summarizeMonth(selectedMonth, []).categories, []);
});

test('relatório aceita o novo ícone', () => {
  const logo = readFileSync(new URL('../public/app-icon-192.png', import.meta.url));
  const pdf = buildMonthlyPdf({ selectedMonth, entries, profileName: 'Teste', logo });
  assert.ok(pdf.output().startsWith('%PDF'));
});
