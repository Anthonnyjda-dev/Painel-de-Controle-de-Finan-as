import nodemailer from 'nodemailer';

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
