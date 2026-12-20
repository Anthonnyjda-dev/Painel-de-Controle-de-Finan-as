import { useEffect, useState } from 'react';
import { FinanceProvider } from './contexts/FinanceContext';
import { financeApi } from './utils/financeApi';
import { Dashboard } from './pages/Dashboard';

const themeKey = 'my_finances_theme';
function App() {
  const [profile, setProfile] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [invite, setInvite] = useState('');
  const [notice, setNotice] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return window.localStorage.getItem(themeKey) === 'dark';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    financeApi('session', 'GET', undefined, controller.signal).then((session) => {
      setProfile(session);
      setLoadingSession(false);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setError('Não foi possível verificar o acesso. Tente entrar novamente.');
      setLoadingSession(false);
    });
    return () => controller.abort();
  }, []);

  async function signIn(event) {
    event.preventDefault();
    if (pending || loadingSession) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (registering) {
        await financeApi('register', 'POST', { username, password, name, invite: invite.trim() });
        setRegistering(false);
        setName('');
        setInvite('');
        setNotice('Conta criada. Entre com seu usuário e senha.');
      } else {
        setProfile(await financeApi('login', 'POST', { username, password }));
        setUsername('');
      }
      setPassword('');
      setPasswordVisible(false);
    } catch (error) {
      setError(error instanceof SyntaxError ? 'Servidor de finanças indisponível.' : error.message);
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await financeApi('logout', 'POST');
      setProfile(null);
    } catch {
      setError('Não foi possível sair. Tente novamente.');
    } finally {
      setPending(false);
    }
  }

  function toggleTheme() {
    const nextDarkMode = !darkMode;
    setDarkMode(nextDarkMode);
    try {
      window.localStorage.setItem(themeKey, nextDarkMode ? 'dark' : 'light');
    } catch {
      // Keep the theme active for this visit when storage is unavailable.
    }
  }

  if (profile) {
    return (
      <FinanceProvider key={profile.id} profileId={profile.id} storeDescriptions={profile.storage === 'database'}>
        <Dashboard
          profileName={profile.name}
          storeDescriptions={profile.storage === 'database'}
          onLogout={signOut}
          sessionError={error}
          darkMode={darkMode}
          onToggleTheme={toggleTheme}
        />
      </FinanceProvider>
    );
  }

  return (
    <main className="dashboard profile-screen" data-theme={darkMode ? 'dark' : 'light'}>
      <section className="panel form-panel profile-panel" aria-labelledby="profile-title">
        <div className="login-header">
          <div className="brand"><span className="brand-icon" aria-hidden="true">$</span>Meu Financeiro</div>
          <button className="theme-toggle" type="button" aria-pressed={darkMode} onClick={toggleTheme}>Modo escuro</button>
        </div>
        <h1 id="profile-title">{registering ? 'Criar conta' : 'Entrar'}</h1>
        {notice && <p role="status">{notice}</p>}
        <form onSubmit={signIn}>
          {registering && <>
            <label htmlFor="account-name">Nome</label>
            <input id="account-name" name="name" autoComplete="name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} required />
            <label htmlFor="invite">Código de convite</label>
            <input id="invite" name="invite" autoComplete="off" autoCapitalize="none" spellCheck={false} value={invite} maxLength={50} onChange={(event) => setInvite(event.target.value)} required />
          </>}
          <label htmlFor="username">Usuário</label>
          <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} maxLength={32} onChange={(event) => setUsername(event.target.value)} required />
          <label htmlFor="password">Senha</label>
          <div className="password-field">
            <input
              id="password"
              name="password"
              type={passwordVisible ? 'text' : 'password'}
              autoComplete={registering ? 'new-password' : 'current-password'}
              minLength={registering ? 15 : undefined}
              maxLength={128}
              aria-describedby={registering ? 'password-hint' : undefined}
              autoCapitalize="none"
              spellCheck={false}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button
              className="password-toggle"
              type="button"
              aria-controls="password"
              aria-label={passwordVisible ? 'Ocultar senha' : 'Mostrar senha'}
              onClick={() => setPasswordVisible((visible) => !visible)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
                <circle cx="12" cy="12" r="2.5" />
                {passwordVisible && <path d="m3 3 18 18" />}
              </svg>
            </button>
          </div>
          {registering && <small id="password-hint">Use pelo menos 15 caracteres.</small>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="save-button" type="submit" disabled={pending || loadingSession}>{loadingSession ? 'Verificando sessão…' : pending ? 'Aguarde…' : registering ? 'Criar conta' : 'Entrar'}</button>
        </form>
        <button className="theme-toggle invite-toggle" type="button" disabled={pending || loadingSession} onClick={() => {
          setRegistering(!registering);
          setError('');
          setNotice('');
          setPassword('');
          setPasswordVisible(false);
          setInvite('');
        }}>{registering ? 'Voltar para entrar' : 'Tenho um convite'}</button>
      </section>
    </main>
  );
}

export default App;
