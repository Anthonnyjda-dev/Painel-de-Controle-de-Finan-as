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
    try {
      setProfile(await financeApi('login', 'POST', { username, password }));
      setUsername('');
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
      <FinanceProvider key={profile.id} profileId={profile.id}>
        <Dashboard
          profileName={profile.name}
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
        <h1 id="profile-title">Entrar</h1>
        <form onSubmit={signIn}>
          <label htmlFor="username">Usuário</label>
          <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(event) => setUsername(event.target.value)} required />
          <label htmlFor="password">Senha</label>
          <div className="password-field">
            <input
              id="password"
              name="password"
              type={passwordVisible ? 'text' : 'password'}
              autoComplete="current-password"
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
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="save-button" type="submit" disabled={pending || loadingSession}>{loadingSession ? 'Verificando sessão…' : pending ? 'Entrando…' : 'Entrar'}</button>
        </form>
      </section>
    </main>
  );
}

export default App;
