import { ProfileEditor } from '../components/ProfileEditor';
import { Avatar } from '../components/Avatar';
import { PeriodNav } from '../components/PeriodNav';
import { Brand } from '../components/Brand';
import { useMemo, useState } from 'react';
import { useFinance } from '../contexts/FinanceContext';
import { formatCurrency, formatDate, localDate, plusDays, weekStart } from '../utils/formatters';
import { summarizeMonth } from '../utils/monthSummary';
import './Dashboard.css';

const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const monthStart = (date, offset = 0) => new Date(date.getFullYear(), date.getMonth() + offset, 1);

function sumByType(entries, type) {
  return entries
    .filter((entry) => entry.type === type)
    .reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0);
}

function TransactionRow({ entry, children }) {
  const isIncome = entry.type === 'income';
  return (
    <li>
      <span className={`entry-icon ${entry.type}`} aria-hidden="true">{isIncome ? '↗' : '↘'}</span>
      <div className="entry-info">
        <strong>{entry.description}</strong>
        <small>{formatDate(entry.date)} · {isIncome ? 'Recebimento' : 'Gasto'}</small>
      </div>
      <strong className={isIncome ? 'green' : 'red'}>
        {isIncome ? '+' : '−'} {formatCurrency(entry.amount)}
      </strong>
      {children}
    </li>
  );
}

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });

function ExpenseBreakdown({ month }) {
  const colors = ['#25967c', '#ef9853', '#7387d5', '#c56787', '#b39444', '#48a8c6', '#9672bc', '#89948e'];
  let offset = 0;
  const slices = [];
  for (const [index, [, cents]] of month.categories.entries()) {
    const start = offset;
    offset += cents / month.totals.expense * 100;
    slices.push(colors[index] + " " + start + "% " + offset + "%");
  }
  return (
    <section className="panel breakdown" aria-labelledby="breakdown-title">
      <h2 id="breakdown-title">Para onde foi meu dinheiro?</h2>
      <p>Toque em uma categoria para ver os gastos. A classificação usa a descrição de cada lançamento.</p>
      <div className="chart-layout">
      <div className="donut" style={{ background: 'conic-gradient(' + slices.join(',') + ')' }} aria-hidden="true">
        <div>Gastos do mês<strong>{formatCurrency(month.totals.expense / 100)}</strong></div>
      </div>
      <div>
      {month.categories.map(([category, cents], index) => {
        const share = cents / month.totals.expense;
        return (
          <details key={category}>
            <summary>
              <span><i style={{ background: colors[index] }} />{category}</span><small>{percent.format(share)}</small>
              <strong>{formatCurrency(cents / 100)}</strong>

            </summary>
            <ul className="entries">
              {month.expenses.filter(item => item.category === category).map((item, index) => (
                <li key={index}>
                  <div className="entry-info">
                    <strong>{item.description || 'Sem descrição'}</strong>
                    <small>{formatDate(item.date)}</small>
                  </div>
                  <strong className="red">{formatCurrency(item.cents / 100)}</strong>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      </div></div>
    </section>
  );
}

export function Dashboard({ profileName, profile, onUpdateProfile, onOpenAdmin, onConfirmEmail, storeDescriptions, onLogout, sessionError, darkMode, onToggleTheme }) {
  const { transactions, addTransaction, deleteTransaction, canImportLegacy, importLegacy, status, retryLoad } = useFinance();
  const [view, setView] = useState('daily');
  const [selectedDay, setSelectedDay] = useState(localDate);
  const [selectedWeek, setSelectedWeek] = useState(() => localDate(weekStart(new Date())));
  const [selectedMonth, setSelectedMonth] = useState(() => monthStart(new Date()));
  const [kind, setKind] = useState('income');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localDate);
  const [error, setError] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const [pending, setPending] = useState(false);
  const canEdit = status === 'ready' && !pending;
  const start = useMemo(() => weekStart(new Date(`${selectedWeek}T12:00:00`)), [selectedWeek]);
  const end = plusDays(start, 6);
  const startKey = localDate(start);
  const endKey = localDate(end);
  const weekEntries = transactions.filter((entry) => entry.date >= startKey && entry.date <= endKey).sort((a, b) => b.date.localeCompare(a.date));
  const incomeCents = sumByType(weekEntries, 'income');
  const expenseCents = sumByType(weekEntries, 'expense');
  const dayEntries = view === 'daily' ? transactions.filter((entry) => entry.date === selectedDay) : [];
  const monthKey = localDate(selectedMonth).slice(0, 7);
  const monthEntries = view === 'monthly' ? transactions
    .filter((entry) => entry.date.slice(0, 7) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date)) : [];
  const month = view === 'monthly' ? summarizeMonth(selectedMonth, monthEntries) : null;
  const balanceCents = incomeCents - expenseCents;
  const hasEntries = weekEntries.length > 0;
  const isCurrentWeek = startKey === localDate(weekStart(new Date()));

  async function downloadMonthlyReport() {
    if (status !== 'ready' || reportStatus === 'loading') return;
    setReportStatus('loading');
    try {
      const { saveMonthlyReport } = await import('../utils/monthlyReport.js');
      await saveMonthlyReport({ profileName, selectedMonth, entries: monthEntries });
      setReportStatus('');
    } catch {
      setReportStatus('error');
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!canEdit) return;
    const value = Number(amount.replace(',', '.'));
    if (!description.trim() || !Number.isFinite(value) || value <= 0 || value > 9007199254740.99 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Preencha descrição, valor positivo e data válida.');
      return;
    }
    setPending(true);
    const saved = await addTransaction({
      description: description.trim(),
      amount: Math.round(value * 100) / 100,
      type: kind,
      date,
      category: 'Geral',
    });
    setPending(false);
    if (!saved) {
      setError('Não foi possível salvar o lançamento. Tente novamente.');
      return;
    }

    setSelectedWeek(localDate(weekStart(new Date(`${date}T12:00:00`))));
    setSelectedDay(date);
    setDescription('');
    setAmount('');
    setError('');
  }

  async function importPreviousEntries() {
    if (!canEdit || !window.confirm(`Copiar os lançamentos antigos deste navegador para o perfil ${profileName}?`)) return;
    setPending(true);
    const imported = await importLegacy();
    setPending(false);
    setImportMessage(imported ? 'Lançamentos antigos importados. Consulte as semanas correspondentes.' : 'Não foi possível importar os lançamentos. Tente novamente.');
  }

  async function removeEntry(entry) {
    if (!canEdit || !window.confirm(`Excluir “${entry.description}”?`)) return;
    setPending(true);
    const deleted = await deleteTransaction(entry.id);
    setPending(false);
    setHistoryError(deleted ? '' : 'Não foi possível excluir o lançamento. Tente novamente.');
  }

  const quickEntry = <section className="panel form-panel"><div className="panel-heading"><div><span className="eyebrow">REGISTRO RÁPIDO</span><h2>Novo lançamento</h2></div></div><div className="kind-switch" role="group" aria-label="Tipo do lançamento"><button className={kind === 'income' ? 'active income' : ''} type="button" aria-pressed={kind === 'income'} onClick={() => setKind('income')}>＋ Recebimento</button><button className={kind === 'expense' ? 'active expense' : ''} type="button" aria-pressed={kind === 'expense'} onClick={() => setKind('expense')}>− Gasto</button></div><form onSubmit={save}><label htmlFor="description">Descrição</label><input id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={kind === 'income' ? 'Ex.: Corridas do dia' : 'Ex.: Combustível'} maxLength={100} required /><div className="input-row"><div><label htmlFor="amount">Valor (R$)</label><input id="amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" required /></div><div><label htmlFor="date">Data</label><input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></div></div>{error && <p className="form-error" role="alert">{error}</p>}<button className="save-button" type="submit" disabled={!canEdit}>Salvar {kind === 'income' ? 'recebimento' : 'gasto'} <span>→</span></button></form></section>;

  return <main className="dashboard" data-theme={darkMode ? 'dark' : 'light'}>
    <div className="shell">
      <header className="topbar">
        <Brand />
        <div className="profile-actions">
          <button className="theme-toggle" type="button" aria-pressed={darkMode} onClick={onToggleTheme}>Modo escuro</button>
          <button className="theme-toggle" type="button" onClick={onLogout}>Sair</button>
        </div>
      </header>
      <section className="intro"><Avatar name={profile.username || profileName} photo={profile.avatar} /><div><h1>Olá, {profileName}</h1>{storeDescriptions && <ProfileEditor profile={profile} onUpdate={onUpdateProfile} />}</div></section>
      {onOpenAdmin && <button className="theme-toggle import-button" type="button" onClick={onOpenAdmin}>Administração</button>}
      {onConfirmEmail && <button className="theme-toggle import-button" type="button" onClick={onConfirmEmail}>Confirmar e-mail</button>}
      {sessionError && <p className="form-error" role="alert">{sessionError}</p>}
      {status === 'loading' && <p role="status">Carregando lançamentos…</p>}
      {status === 'error' && (
        <div role="alert">
          <p className="form-error">Não foi possível carregar os lançamentos.</p>
          <button className="theme-toggle import-button" type="button" onClick={retryLoad}>Tentar novamente</button>
        </div>
      )}
      {canImportLegacy && (
        <button className="theme-toggle import-button" type="button" onClick={importPreviousEntries} disabled={!canEdit}>
          Importar lançamentos antigos
        </button>
      )}
      {importMessage && <p role="status">{importMessage}</p>}
      <PeriodNav view={view} select={setView} />
      {view === 'monthly' && (
        <>
          <section className="weekbar" aria-label="Selecionar mês">
            <div>
              <span className="eyebrow">MÊS SELECIONADO</span>
              <strong aria-live="polite">{monthFormatter.format(selectedMonth)}</strong>
            </div>
            <div className="week-actions">
              <button type="button" aria-label="Mês anterior" onClick={() => setSelectedMonth((month) => monthStart(month, -1))}>‹</button>
              <button type="button" className="today-button" onClick={() => setSelectedMonth(monthStart(new Date()))}>Mês atual</button>
              <button type="button" aria-label="Próximo mês" onClick={() => setSelectedMonth((month) => monthStart(month, 1))}>›</button>
            </div>
          </section>
          {status === 'ready' && (
            <>
              <section className="overview" aria-label="Resumo do mês">
                <div className="balance-card">
                  <span>Saldo do mês</span>
                  <strong>{formatCurrency((month.totals.income - month.totals.expense) / 100)}</strong>
                </div>
                <div className="stat-card">
                  <span>↗ Ganhos do mês</span>
                  <strong className="green">{formatCurrency(month.totals.income / 100)}</strong>
                </div>
                <div className="stat-card">
                  <span>↘ Gastos do mês</span>
                  <strong className="red">{formatCurrency(month.totals.expense / 100)}</strong>
                </div>
              </section>
              {month.totals.expense > 0 && <ExpenseBreakdown key={monthKey} month={month} />}
              <button className="theme-toggle import-button" type="button"
                disabled={reportStatus === 'loading'} onClick={downloadMonthlyReport}>
                {reportStatus === 'loading' ? 'Gerando relatório…' : 'Baixar relatório em PDF'}
              </button>
              {reportStatus === 'error' && <p className="form-error" role="alert">Não foi possível gerar o relatório. Tente novamente.</p>}
              <section className="panel history-panel" aria-labelledby="monthly-history-title">
                <div className="panel-heading">
                  <h2 id="monthly-history-title">Lançamentos do mês</h2>
                </div>
                {monthEntries.length ? (
                  <ul className="entries">
                    {monthEntries.map((entry) => <TransactionRow key={entry.id} entry={entry} />)}
                  </ul>
                ) : <p>Nenhum lançamento neste mês.</p>}
              </section>
            </>
          )}
        </>
      )}
      {view === 'daily' && (
        <section aria-label="Resumo diário">
          <div className="weekbar form-panel day-selector">
            <label htmlFor="selected-day">Data do resumo</label>
            <input id="selected-day" type="date" value={selectedDay} onChange={(event) => { setSelectedDay(event.target.value); if (event.target.value) setDate(event.target.value); }} />
          </div>
          {selectedDay && status === 'ready' && (
            <>
              <div className="overview">
                <div className="balance-card">
                  <span>Saldo do dia</span>
                  <strong>{formatCurrency((sumByType(dayEntries, 'income') - sumByType(dayEntries, 'expense')) / 100)}</strong>
                </div>
                <div className="stat-card">
                  <span>↗ Ganhos do dia</span>
                  <strong className="green">{formatCurrency(sumByType(dayEntries, 'income') / 100)}</strong>
                </div>
                <div className="stat-card">
                  <span>↘ Gastos do dia</span>
                  <strong className="red">{formatCurrency(sumByType(dayEntries, 'expense') / 100)}</strong>
                </div>
              </div>
              <div className="content-grid">
              {quickEntry}
              <section className="panel history-panel" aria-labelledby="daily-history-title">
                <div className="panel-heading">
                  <h2 id="daily-history-title">Lançamentos do dia</h2>
                </div>
                {dayEntries.length === 0 ? (
                  <p>Nenhum lançamento nessa data.</p>
                ) : (
                  <ul className="entries">
                    {dayEntries.map((entry) => <TransactionRow key={entry.id} entry={entry} />)}
                  </ul>
                )}
              </section>
              </div>
            </>
          )}
        </section>
      )}
      {view === 'weekly' && (
        <>
          <section className="weekbar" aria-label="Selecionar semana"><div><span className="eyebrow">SEMANA SELECIONADA</span><strong>{formatDate(startKey)} a {formatDate(endKey)}</strong><small>Segunda a domingo {isCurrentWeek ? '· Semana atual' : ''}</small></div><div className="week-actions"><button type="button" aria-label="Semana anterior" onClick={() => setSelectedWeek(localDate(plusDays(start, -7)))}>‹</button><button className="today-button" type="button" onClick={() => setSelectedWeek(localDate(weekStart(new Date())))}>Hoje</button><button type="button" aria-label="Próxima semana" onClick={() => setSelectedWeek(localDate(plusDays(start, 7)))}>›</button></div></section>
          <section className="overview" aria-label="Resumo da semana"><div className="balance-card"><span>Saldo da semana</span><strong>{formatCurrency(balanceCents / 100)}</strong><p>{!hasEntries ? 'Adicione um lançamento para começar.' : balanceCents < 0 ? 'Atenção: seus gastos superaram os ganhos.' : expenseCents * 10 > incomeCents * 7 ? 'Atenção: os gastos estão próximos dos ganhos.' : 'Seus ganhos estão acima dos gastos.'}</p></div><div className="stat-card"><span>↗ Ganhos</span><strong className="green">{formatCurrency(incomeCents / 100)}</strong><small>Recebimentos da semana</small></div><div className="stat-card"><span>↘ Gastos</span><strong className="red">{formatCurrency(expenseCents / 100)}</strong><small>Despesas da semana</small></div></section>
          <div className="content-grid">{quickEntry}
          <section className="panel history-panel"><div className="panel-heading"><div><span className="eyebrow">MOVIMENTAÇÕES</span><h2>Histórico da semana</h2></div><span className="count">{weekEntries.length} registros</span></div>{historyError && <p className="form-error" role="alert">{historyError}</p>}{!hasEntries ? <div className="empty"><span>▤</span><h3>Nenhum lançamento nesta semana</h3><p>Seus recebimentos e gastos aparecerão aqui.</p></div> : <ul className="entries">{weekEntries.map((entry) => <TransactionRow key={entry.id} entry={entry}><button type="button" className="delete" aria-label={`Excluir ${entry.description}`} title="Excluir lançamento" onClick={() => removeEntry(entry)} disabled={!canEdit}>×</button></TransactionRow>)}</ul>}</section></div>
        </>
      )}
      <footer>{storeDescriptions
        ? 'Seus lançamentos são salvos na sua conta.'
        : 'Valores e datas são salvos no banco. As descrições ficam neste navegador.'}</footer>
    </div>
  </main>;
}
