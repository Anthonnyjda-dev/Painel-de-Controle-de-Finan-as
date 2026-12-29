import { Brand } from '../components/Brand';
import { useEffect, useState } from 'react';
import { financeApi } from '../utils/financeApi';
import './AdminPanel.css';

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const actions = {
  grant_admin: 'Permissão concedida',
  revoke_admin: 'Permissão revogada',
  resend_confirmation: 'Reenvio de confirmação',
  send_recovery: 'Envio de recuperação',
};
const outcomes = {
  pending: 'Pendente',
  completed: 'Concluído',
  mail_failed: 'Falha no envio',
  unavailable: 'Indisponível',
};

export function AdminPanel({ darkMode, onBack }) {
  const [query, setQuery] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      financeApi(`adminaccounts?page=${page}`, 'GET', undefined, controller.signal),
      financeApi('adminsummary', 'GET', undefined, controller.signal),
    ]).then(([list, summary]) => {
      if (!controller.signal.aborted) {
        setData({ ...summary, ...list, page, refresh });
        setLoadError('');
      }
    }).catch((failure) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [page, refresh]);

  async function sendSupport(account, action) {
    if (sending || !window.confirm(`Enviar e-mail para a conta ${account.username}?`)) return;
    setSending(true);
    setNotice('');
    setError('');
    try {
      await financeApi('adminsupport', 'POST', { targetId: account.id, action });
      setNotice('O provedor aceitou o envio.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSending(false);
      setRefresh((value) => value + 1);
    }
  }

  const loading = !loadError && (!data || data.page !== page || data.refresh !== refresh);

  const accounts = data?.accounts.filter(account =>
    (!onlyPending || !account.emailVerified) &&
    [account.username, account.email].some(value => value?.toLowerCase().includes(query.trim().toLowerCase()))
  ) ?? [];

  return (
    <main className="dashboard" data-theme={darkMode ? 'dark' : 'light'}>
      <div className="shell admin-shell">
        <header className="topbar">
          <Brand />
          <button className="theme-toggle" type="button" onClick={onBack}>Meu painel</button>
        </header>
        <h1>Administração</h1>
        {notice && <p role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading && <p role="status">Carregando administração…</p>}
        {loadError && (
          <>
            <p className="form-error" role="alert">{loadError}</p>
            <button className="theme-toggle" type="button" onClick={() => { setLoadError(''); setRefresh((value) => value + 1); }}>Tentar novamente</button>
          </>
        )}
        {data && !loadError && (
          <>
            <dl className="admin-metrics" aria-label="Indicadores operacionais">
              <div className="stat-card"><dt>Contas cadastradas</dt><dd>{data.totalAccounts}</dd></div>
              <div className="stat-card"><dt>E-mails confirmados</dt><dd>{data.verified}</dd></div>
              <div className="stat-card"><dt>Falhas de cadastro · 30 dias</dt><dd>{data.registrationFailures}</dd></div>
              <div className="stat-card"><dt>Falhas de envio · 30 dias</dt><dd>{data.emailFailures}</dd></div>
            </dl>
            <section className="panel form-panel" aria-labelledby="admin-accounts-title">
              <h2 id="admin-accounts-title">Contas</h2>
              <label htmlFor="search-account">Buscar nesta página</label>
              <input id="search-account" type="search" placeholder="Usuário ou e-mail" value={query} onChange={e => setQuery(e.target.value)} />
              <button className="theme-toggle pending-filter" aria-pressed={onlyPending} onClick={() => setOnlyPending(!onlyPending)}>Só confirmações pendentes</button>
              <p aria-live="polite">{accounts.length} conta(s) · Página {page}</p>
              <ul className="admin-list">
                {accounts.map((account) => (
                  <li key={account.id}>
                    <div>
                      <strong>{account.username}</strong>
                      <span>{account.email || 'Sem e-mail'}</span>
                      <span>{dateTime.format(new Date(account.createdAt))}</span><span className={account.emailVerified ? "green" : "red"}>{account.emailVerified ? 'Confirmado' : 'Não confirmado'}</span>
                    </div>
                    {account.email && (
                      <button className="theme-toggle" type="button" disabled={sending || loading}
                        onClick={() => sendSupport(account, account.emailVerified ? 'send_recovery' : 'resend_confirmation')}>
                        {account.emailVerified ? 'Enviar recuperação' : 'Reenviar confirmação'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <nav className="week-actions" aria-label="Páginas de contas">
                <button type="button" disabled={page === 1 || loading || sending} onClick={() => setPage(page - 1)}>Anterior</button>
                <button type="button" disabled={!data.hasNext || loading || sending} onClick={() => setPage(page + 1)}>Próxima</button>
              </nav>
            </section>
            <details className="panel">
              <summary>Últimas ações administrativas</summary>
              {data.audit.length === 0 && <p>Nenhuma ação registrada.</p>}
              <ul className="admin-list">
                {data.audit.map((event) => (
                  <li key={event.id}>
                    <div>
                      <strong>{actions[event.action]} · {outcomes[event.outcome]}</strong>
                      <span>{event.actor || 'Operação no servidor'} → {event.target || event.targetId}</span>
                      <span>{dateTime.format(new Date(event.createdAt))}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </div>
    </main>
  );
}
