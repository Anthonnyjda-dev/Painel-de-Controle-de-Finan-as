import { Brand } from "./Brand";
import { useState } from 'react';
import { financeApi } from '../utils/financeApi';

export function EmailConfirmation({ initialEmail, darkMode, onBack, onConfirmed }) {
  const [email, setEmail] = useState(initialEmail || '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function submit(event, action) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (action === 'email') {
        await financeApi(action, 'POST', { email, password });
        setPassword('');
        setNotice('Código enviado. Confira sua caixa de entrada.');
      } else {
        await financeApi(action, 'POST', { code: code.trim() });
        await onConfirmed();
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="dashboard profile-screen" data-theme={darkMode ? 'dark' : 'light'}>
      <section className="panel form-panel profile-panel" aria-labelledby="email-title">
        <Brand />
        <h1 id="email-title">Confirmar e-mail</h1>
        <form onSubmit={(event) => submit(event, 'verifyemail')}>
          <label htmlFor="email-confirmation-code">Código recebido</label>
          <input id="email-confirmation-code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={50} value={code} onChange={(event) => setCode(event.target.value)} required />
          <button className="save-button" disabled={pending}>Confirmar e-mail</button>
        </form>
        <form onSubmit={(event) => submit(event, 'email')}>
          <label htmlFor="account-email">E-mail da conta</label>
          <input id="account-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="account-password">Senha atual</label>
          <input id="account-password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <button className="theme-toggle invite-toggle" disabled={pending}>Enviar novo código</button>
        </form>
        {notice && <p role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="theme-toggle invite-toggle" type="button" onClick={onBack} disabled={pending}>Voltar ao painel</button>
      </section>
    </main>
  );
}
