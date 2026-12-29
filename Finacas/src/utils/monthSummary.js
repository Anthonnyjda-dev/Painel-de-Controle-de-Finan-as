import { localDate, plusDays, weekStart } from './formatters.js';

const expenseRules = [
  ['Alimentação', /\b(almocos?|lanches?|janta(?:r|res|s)?|refeicoes?|refeicao|restaurantes?|cafeterias?|padarias?|pizzas?|ifood|hamburguer(?:es)?|mercados?|supermercados?|feira)\b/],
  ['Transporte', /\b(combustivel|gasolina|etanol|diesel|abastecimento|uber|taxi|onibus|metro|pedagio|estacionamento|oficina|pneus?)\b/],
  ['Moradia e contas', /\b(aluguel|condominio|energia|luz|agua|internet|telefone|gas de cozinha)\b/],
  ['Saúde', /\b(farmacias?|medicamentos?|remedios?|consultas?|exames?|dentistas?|hospital|plano de saude)\b/],
  ['Educação', /\b(escolas?|faculdades?|cursos?|livros?|material escolar)\b/],
  ['Lazer', /\b(cinema|shows?|teatro|streaming|netflix|spotify|jogos?|passeios?)\b/],
  ['Compras pessoais', /\b(roupas?|calcados?|sapatos?|presentes?|vestuario|cosmeticos?|cabeleireiro|barbearia)\b/],
];

export function categorizeExpense(description) {
  const normalized = String(description ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return expenseRules.find(([, words]) => words.test(normalized))?.[0] ?? 'Outros';
}

export function summarizeMonth(selectedMonth, entries) {
  const firstDay = new Date(selectedMonth.getFullYear(), selectedMonth.getMonth(), 1);
  const lastDay = new Date(firstDay.getFullYear(), firstDay.getMonth() + 1, 0);
  const firstKey = localDate(firstDay);
  const lastKey = localDate(lastDay);
  const weeks = new Map();
  for (let start = weekStart(firstDay); start <= lastDay; start = plusDays(start, 7)) {
    weeks.set(localDate(start), {
      start: localDate(start < firstDay ? firstDay : start),
      end: localDate(plusDays(start, 6) > lastDay ? lastDay : plusDays(start, 6)),
      income: 0,
      expense: 0,
    });
  }

  const totals = { income: 0, expense: 0 };
  const categories = new Map();
  const expenses = [];

  const ordered = entries.filter(({ date }) => date >= firstKey && date <= lastKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of ordered) {
    const cents = Math.round(entry.amount * 100);
    const week = weeks.get(localDate(weekStart(new Date(`${entry.date}T12:00:00`))));
    week[entry.type] += cents;
    totals[entry.type] += cents;
    if (entry.type === 'expense') {
      const category = categorizeExpense(entry.description);
      categories.set(category, (categories.get(category) ?? 0) + cents);
      expenses.push({ date: entry.date, description: entry.description, category, cents });
    }
  }

  return { firstKey, lastKey, totals, weeks: [...weeks.values()], categories: [...categories].sort((a, b) => b[1] - a[1]), expenses };
}

