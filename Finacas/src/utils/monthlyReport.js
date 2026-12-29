import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatCurrency, formatDate, localDate } from './formatters.js';

import { summarizeMonth } from './monthSummary.js';
export { categorizeExpense, summarizeMonth } from './monthSummary.js';

const money = (cents) => formatCurrency(cents / 100).replace(/\u00a0/g, ' ');
const petrol = '#005950';

export function buildMonthlyPdf({ profileName, selectedMonth, entries, logo }) {
  const report = summarizeMonth(selectedMonth, entries);
  const document = new jsPDF({ format: 'a4', compress: true });
  document.setProperties({ title: 'Relatório mensal · Meu Financeiro', author: 'Meu Financeiro' });

  function table(title, startY, head, body, columnStyles = {}) {
    autoTable(document, {
      startY,
      margin: { top: 20, right: 15, bottom: 19, left: 15 },
      head: [[{ content: title, colSpan: head.length }], head],
      body,
      styles: { font: 'helvetica', fontSize: 10, cellPadding: 2.7, overflow: 'linebreak', valign: 'middle' },
      headStyles: { fillColor: petrol, textColor: '#ffffff' },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      columnStyles,
    });
    return document.lastAutoTable.finalY + 7;
  }

  document.addImage(logo, 'PNG', 15, 12, 19, 19);
  document.setTextColor('#003f40');
  document.setFont('helvetica', 'bold');
  document.setFontSize(18);
  document.text('Relatório mensal', 39, 19);
  document.setFont('helvetica', 'normal');
  document.setFontSize(10);
  document.text('Meu Financeiro', 39, 26);
  const nameLines = document.splitTextToSize(`Usuário: ${profileName}`, 180);
  document.text(nameLines, 15, 39);
  const dateY = 39 + nameLines.length * 5;
  document.text(`Período: ${formatDate(report.firstKey)} a ${formatDate(report.lastKey)}`, 15, dateY);

  const totals = ({ income, expense }) => [money(income), money(expense), money(income - expense)];
  const totalsHead = ['Ganhos', 'Gastos', 'Saldo'];
  let y = table('Resultado do mês', dateY + 5, totalsHead, [totals(report.totals)]);
  y = table('Resultados semanais (dias do mês selecionado)', y, ['Período', ...totalsHead],
    report.weeks.map(({ start, end, ...week }) => [`${formatDate(start)} a ${formatDate(end)}`, ...totals(week)]));
  y = table('Gastos por categoria', y, ['Categoria', 'Total'],
    report.categories.length ? report.categories.map(([category, cents]) => [category, money(cents)])
      : [[{ content: 'Nenhum gasto no período.', colSpan: 2 }]],
    { 1: { halign: 'right', cellWidth: 42 } });
  table('Detalhamento dos gastos', y, ['Data', 'Descrição', 'Categoria', 'Valor'],
    report.expenses.length ? report.expenses.map(({ date, description, category, cents }) => [
      formatDate(date), description || 'Sem descrição', category, money(cents),
    ]) : [[{ content: 'Nenhum gasto no período.', colSpan: 4 }]],
    { 0: { cellWidth: 26 }, 2: { cellWidth: 44 }, 3: { halign: 'right', cellWidth: 36 } });

  const pages = document.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    document.setPage(page);
    const pageHeight = document.internal.pageSize.getHeight();
    document.setDrawColor('#c4d9d1');
    document.line(15, pageHeight - 15, 195, pageHeight - 15);
    document.setFont('helvetica', 'normal');
    document.setFontSize(9);
    document.setTextColor('#496861');
    document.text('Meu Financeiro | Registro de ganhos e gastos', 15, pageHeight - 9);
    document.text(`Página ${page} de ${pages}`, 195, pageHeight - 9, { align: 'right' });
  }
  return document;
}

export async function saveMonthlyReport(report) {
  const response = await fetch(`${import.meta.env.BASE_URL}app-icon-192.png`);
  if (!response.ok) throw new Error('Não foi possível carregar a logo.');
  const logo = new Uint8Array(await response.arrayBuffer());
  const document = buildMonthlyPdf({ ...report, logo });
  document.save(`meu-financeiro-${localDate(report.selectedMonth).slice(0, 7)}.pdf`);
}
