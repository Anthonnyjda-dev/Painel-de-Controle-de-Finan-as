import { useState } from 'react';

export function Avatar({ photo, name }) {
  return photo ? <img className="avatar" src={photo} alt="Foto de perfil" /> :
    <span className="avatar" aria-hidden="true">{name.trim()[0]?.toUpperCase() || '?'}</span>;
}

export function PhotoPicker({ name, photo, onChange, busy, setBusy }) {
  const [error, setError] = useState('');
  async function choose(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 ** 2) {
      return setError('Use uma foto JPG, PNG ou WebP de até 8 MB.');
    }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      const side = Math.min(image.width, image.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 192;
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff8e9';
      context.fillRect(0, 0, 192, 192);
      context.drawImage(image, (image.width-side)/2, (image.height-side)/2, side, side, 0, 0, 192, 192);
      image.close();
      onChange(canvas.toDataURL('image/jpeg', 0.84));
    } catch {
      setError('Não foi possível abrir a foto. Escolha outra imagem.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="photo-picker">
    <Avatar name={name} photo={photo} />
    <label>Foto opcional
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={choose} />
    </label>
    {photo && <button type="button" className="theme-toggle" disabled={busy} onClick={() => onChange(null)}>Remover</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
