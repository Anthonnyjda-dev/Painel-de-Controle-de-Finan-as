import { PhotoPicker } from './components/Avatar';
import { Brand } from './components/Brand';
import { useEffect, useState } from 'react';
import { EmailConfirmation } from './components/EmailConfirmation';
import { FinanceProvider } from './contexts/FinanceContext';
import { financeApi } from './utils/financeApi';
import { AdminPanel } from './pages/AdminPanel';
import { Dashboard } from './pages/Dashboard';

const themeKey = 'my_finances_theme';
function App() {
  const [profile, setProfile] = useState(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [loadingSession, setLoadingSession] = useState(true);
  const [photo, setPhoto] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('login');
  const registering = mode === 'register';
  const resetting = mode === 'reset';
  const recovering = mode === 'recover';
  const verifyingRegistration = mode === 'verifyregistration';
  const resendingVerification = mode === 'resendverification';
  const changingPassword = registering || resetting;
  const formTitles = { login: 'Entrar', register: 'Criar conta', recover: 'Recuperar senha', reset: 'Redefinir senha', verifyregistration: 'Confirmar e-mail', resendverification: 'Reenviar código' };
  const [email, setEmail] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [confirmingEmail, setConfirmingEmail] = useState(false);
  const [accessCode, setAccessCode] = useState('');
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

  async function submitAccessForm(event) {
    event.preventDefault();
    if (pending || processing || loadingSession) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        setProfile(await financeApi('login', 'POST', { username, password }));
        setUsername('');
      } else if (recovering) {
        await financeApi('recover', 'POST', { email });
        setUsername(email);
        setMode('reset');
        setNotice('Se o e-mail estiver confirmado, você receberá um código de recuperação.');
      } else if (registering) {
        const result = await financeApi(mode, 'POST', { username, email, password, passwordConfirmation, avatar: photo });
        setPhoto(null);
        setMode('verifyregistration');
        setNotice(result.emailSent ? 'Enviamos um código para seu e-mail.' : 'O e-mail não pôde ser enviado. Solicite um novo código.');
      } else if (resendingVerification) {
        await financeApi(mode, 'POST', { username, password });
        setMode('verifyregistration');
        setNotice('Enviamos um novo código para seu e-mail.');
      } else if (verifyingRegistration) {
        setProfile(await financeApi(mode, 'POST', { code: accessCode.trim() }));
        setMode('login');
        setUsername('');
        setAccessCode('');
      } else {
        await financeApi(mode, 'POST', { username, password, code: accessCode.trim() });
        setMode('login');
        setUsername('');
        setAccessCode('');
        setNotice('Senha redefinida. Entre com sua nova senha.');
      }
      setPasswordConfirmation('');
      setPassword('');
      setPasswordVisible(false);
    } catch (error) {
      if (error.code === 'email_confirmation_required') {
        changeMode('verifyregistration');
        setNotice(error.message);
      } else if (error.code === 'registration_session_required') {
        changeMode('login');
        setNotice(error.message);
      } else {
        setError(error instanceof SyntaxError ? 'Servidor de finanças indisponível.' : error.message);
      }
    } finally {
      setPending(false);
    }
  }

  function changeMode(nextMode) {
    setPhoto(null);
    setMode(nextMode);
    setError('');
    setNotice('');
    setPassword('');
    setPasswordVisible(false);
    setAccessCode('');
    setPasswordConfirmation('');
  }

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await financeApi('logout', 'POST');
      setProfile(null);
      setAdminOpen(false);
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

  if (profile?.isAdmin && adminOpen) {
    return <AdminPanel darkMode={darkMode} onBack={() => setAdminOpen(false)} />;
  }

  if (profile && confirmingEmail) {
    return <EmailConfirmation
      initialEmail={profile.email}
      darkMode={darkMode}
      onBack={() => setConfirmingEmail(false)}
      onConfirmed={async () => {
        const session = await financeApi('session');
        setProfile(session);
        setConfirmingEmail(false);
      }}
    />;
  }

  if (profile) {
    return (
      <FinanceProvider key={profile.id} profileId={profile.id} storeDescriptions={profile.storage === 'database'}>
        <Dashboard
          profileName={profile.name} profile={profile} onUpdateProfile={setProfile}
          onOpenAdmin={profile.isAdmin ? () => setAdminOpen(true) : undefined}
          onConfirmEmail={profile.storage === 'database' && !profile.emailVerified ? () => setConfirmingEmail(true) : undefined}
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
          <Brand />
          <button className="theme-toggle" type="button" aria-pressed={darkMode} onClick={toggleTheme}>Modo escuro</button>
        </div>
        <h1 id="profile-title">{formTitles[mode]}</h1>
        {notice && <p role="status">{notice}</p>}
        {recovering && <p>Informe o e-mail confirmado na sua conta.</p>}
        {resetting && <p>Use o código recebido por e-mail ou fornecido pelo responsável pelo Meu Financeiro.</p>}
        <form onSubmit={submitAccessForm}>
          {registering && <PhotoPicker name={username} photo={photo} onChange={setPhoto} busy={processing || pending} setBusy={setProcessing} />}
          {(registering || recovering) && <>
            <label htmlFor="signup-email">E-mail</label>
            <input id="signup-email" name="email" type="email" autoComplete="email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} required />
          </>}
          {(resetting || verifyingRegistration) && <>
            <label htmlFor="access-code">{verifyingRegistration ? 'Código de confirmação' : 'Código de recuperação'}</label>
            <input id="access-code" name="access-code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={accessCode} inputMode={verifyingRegistration ? 'numeric' : undefined} maxLength={verifyingRegistration ? 6 : 50} onChange={(event) => setAccessCode(event.target.value)} required />
          </>}
          {!recovering && !verifyingRegistration && <>
            <label htmlFor="username">{resetting ? 'E-mail ou nome de usuário' : 'Nome de usuário'}</label>
            <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} maxLength={resetting ? 254 : 32} onChange={(event) => setUsername(event.target.value)} required />
            <label htmlFor="password">{resetting ? 'Nova senha' : 'Senha'}</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={passwordVisible ? 'text' : 'password'}
                autoComplete={changingPassword ? 'new-password' : 'current-password'}
                minLength={changingPassword ? 8 : undefined}
                maxLength={128}
                aria-describedby={changingPassword ? 'password-hint' : undefined}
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
            {changingPassword && <small id="password-hint">Use pelo menos 8 caracteres.</small>}
            {registering && <>
              <label htmlFor="password-confirmation">Confirmar senha</label>
              <input id="password-confirmation" type="password" autoComplete="new-password" value={passwordConfirmation} minLength={8} maxLength={128} onChange={(event) => setPasswordConfirmation(event.target.value)} required />
            </>}
          </>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="save-button" type="submit" disabled={pending || processing || loadingSession}>{loadingSession ? 'Verificando sessão…' : pending ? 'Aguarde…' : recovering ? 'Enviar código por e-mail' : formTitles[mode]}</button>
        </form>
        {verifyingRegistration && <button className="theme-toggle invite-toggle" type="button" disabled={pending} onClick={() => changeMode('resendverification')}>Reenviar código</button>}
        {resendingVerification && <button className="theme-toggle invite-toggle" type="button" disabled={pending} onClick={() => changeMode('verifyregistration')}>Voltar à confirmação</button>}
        {recovering && <button className="theme-toggle invite-toggle" type="button" disabled={pending} onClick={() => changeMode('reset')}>Já tenho um código</button>}
        {mode === 'login' ? (
          <>
            <button className="theme-toggle invite-toggle" type="button" disabled={pending || processing || loadingSession} onClick={() => changeMode('recover')}>Esqueci minha senha</button>
            <button className="theme-toggle invite-toggle" type="button" disabled={pending || processing || loadingSession} onClick={() => changeMode('register')}>Criar conta</button>
          </>
        ) : (
          <button className="theme-toggle invite-toggle" type="button" disabled={pending || processing || loadingSession} onClick={() => changeMode('login')}>Voltar para entrar</button>
        )}
      </section>
    </main>
  );
}

export default App;
