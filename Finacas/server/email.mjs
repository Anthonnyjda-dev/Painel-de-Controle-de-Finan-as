import nodemailer from 'nodemailer';

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => htmlEntities[character]);

function confirmationEmail(url, instructions, code) {
  const logo = new URL('app-icon-192.png', url);
  return `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 12px;background:#f5f7fb;color:#152238;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e7ebf2;border-radius:16px">
        <tr><td style="padding:24px">
          <img src="${escapeHtml(logo.href)}" width="52" height="52" alt="Meu Financeiro" style="display:block;border-radius:10px">
          <h1 style="font-size:22px;margin:18px 0 12px">Confirme seu e-mail</h1>
          <p style="font-size:15px;line-height:1.5;margin:0 0 18px">${escapeHtml(instructions)}</p>
          <p style="font-size:13px;margin:0 0 6px">Código de verificação</p>
          <p style="margin:0;padding:14px;background:#eef2ff;border:1px solid #dce3ed;border-radius:8px;color:#233fb5;text-align:center;font:700 30px monospace;user-select:all">${escapeHtml(code)}</p>
          <p style="font-size:13px;line-height:1.5;color:#55647b;margin:8px 0 18px">Selecione o código acima, copie e cole na tela de confirmação.</p>
          <a href="${escapeHtml(url.href)}" style="color:#2448d9;font-size:14px;font-weight:bold">Abrir Meu Financeiro</a>
          <p style="font-size:12px;color:#55647b;margin:20px 0 0">Se você não solicitou este e-mail, ignore esta mensagem.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function createEmailSender(config) {
  const useResend = Boolean(config.RESEND_API_KEY && config.EMAIL_FROM);
  const gmailUser = config.GMAIL_SMTP_USER?.trim();
  const gmailPassword = config.GMAIL_SMTP_APP_PASSWORD?.replace(/\s/g, '');
  const useGmail = Boolean(gmailUser && gmailPassword);
  if ((!useResend && !useGmail) || !config.APP_PUBLIC_URL) return null;

  const url = new URL(config.APP_PUBLIC_URL);
  if (url.protocol !== 'https:' && (url.protocol !== 'http:' || url.hostname !== 'localhost')) {
    throw new Error('APP_PUBLIC_URL inválida');
  }
  const smtp = !useResend && nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: gmailUser, pass: gmailPassword },
    connectionTimeout: 4000,
    greetingTimeout: 4000,
    socketTimeout: 4000,
  });

  return async function sendEmail({ to, kind, code }) {
    const confirmation = kind !== 'reset';
    const subject = confirmation ? 'Confirme seu e-mail no Meu Financeiro' : 'Redefina sua senha do Meu Financeiro';
    const instructions = kind === 'signup'
      ? 'Seu cadastro foi registrado. Na tela de confirmação do Meu Financeiro, informe o código de 6 dígitos abaixo para abrir seu painel. Ele vale por 30 minutos.'
      : confirmation
      ? 'Seu cadastro foi registrado. Entre na sua conta, abra Confirmar e-mail e informe o código de 6 dígitos abaixo. Ele vale por 30 minutos.'
      : 'Abra Esqueci minha senha e depois Já tenho um código. Informe seu e-mail, o código abaixo e a nova senha. O código vale por 30 minutos.';
    const message = {
      from: useResend ? config.EMAIL_FROM : `Meu Financeiro <${gmailUser}>`,
      to: [to],
      subject,
      text: `${instructions}\n\n${url.href}\n\nCódigo: ${code}\n\nSe você não solicitou este e-mail, ignore esta mensagem.`,
      ...(confirmation ? { html: confirmationEmail(url, instructions, code) } : {}),
    };
    if (smtp) {
      await smtp.sendMail(message);
      return;
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`Serviço de e-mail retornou HTTP ${response.status}`);
  };
}
