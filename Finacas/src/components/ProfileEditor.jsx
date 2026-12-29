import { useRef, useState } from 'react';
import { financeApi } from '../utils/financeApi';
import { PhotoPicker } from './Avatar';

export function ProfileEditor({ profile, onUpdate }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('');
  function close() {
    dialog.current.close();
    setOpen(false);
  }

  return <div className="profile-access">
    <button type="button" className="theme-toggle" aria-haspopup="dialog" onClick={() => {
      setSaved('');
      setOpen(true);
      dialog.current.showModal();
    }}>Editar perfil</button>
    <span role="status">{saved}</span>
    <dialog ref={dialog} className="panel form-panel profile-editor" aria-labelledby="editor-title"
      onClose={() => setOpen(false)}>
      {open && <ProfileForm profile={profile} onCancel={close} onSave={updated => {
        onUpdate(updated);
        setSaved('Perfil atualizado.');
        close();
      }} />}
    </dialog>
  </div>;
}

function ProfileForm({ profile, onSave, onCancel }) {
  const [name, setName] = useState(profile.name);
  const [username, setUsername] = useState(profile.username);
  const [photo, setPhoto] = useState(profile.avatar ?? null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const rename = username.trim().toLowerCase() !== profile.username;
  const busy = processing || saving;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const password = new FormData(event.currentTarget).get('password');
    setError('');
    setSaving(true);
    try {
      const result = await financeApi('profile', 'POST', {
        accountId: profile.id, name, username, avatar: photo, password,
      });
      onSave(result);
    } catch (failure) {
      setError(failure.message || 'Não foi possível salvar o perfil.');
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={submit}>
    <h2 id="editor-title">Editar perfil</h2>
    <PhotoPicker name={username} photo={photo} onChange={setPhoto} busy={busy} setBusy={setProcessing} />
    <label htmlFor="display-name">Nome de exibição</label>
    <input id="display-name" value={name} maxLength={60} required disabled={saving}
      onChange={event => setName(event.target.value)} />
    <small>Usado na saudação e no relatório mensal.</small>
    <label htmlFor="profile-username">Nome de usuário</label>
    <input id="profile-username" autoComplete="username" autoCapitalize="none" spellCheck={false}
      value={username} minLength={3} maxLength={32} required disabled={saving}
      onChange={event => setUsername(event.target.value)} />
    <small>De 3 a 32 caracteres. Use letras sem acento, números, ponto, hífen ou sublinhado.</small>
    {rename && <>
      <label htmlFor="current-password">Senha atual</label>
      <input id="current-password" name="password" type="password" autoComplete="current-password"
        required maxLength={128} disabled={saving} />
      <small>No próximo acesso, entre com o novo nome de usuário.</small>
    </>}
    <div className="profile-email">
      <strong>E-mail {profile.emailVerified ? 'confirmado' : 'não confirmado'}</strong>
      <p>{profile.email || 'Sem e-mail cadastrado'}</p>
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <button className="save-button" disabled={busy || !name.trim()} type="submit">
      {saving ? 'Salvando…' : 'Salvar alterações'}
    </button>
    <button type="button" className="theme-toggle invite-toggle" disabled={saving} onClick={onCancel}>Cancelar</button>
  </form>;
}
