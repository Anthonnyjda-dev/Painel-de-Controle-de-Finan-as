export function createEmailSender(config) {
  if (!config.RESEND_API_KEY || !config.EMAIL_FROM || !config.APP_PUBLIC_URL) return null;
  const url = new URL(config.APP_PUBLIC_URL);
  if (url.protocol !== 'https:' && (url.protocol !== 'http:' || url.hostname !== 'localhost')) {
    throw new Error('APP_PUBLIC_URL inválida');
  }

  return async function sendEmail({ to, kind, code }) {
    const confirmation = kind === 'confirmation';
    const subject = confirmation ? 'Confirme seu e-mail no Meu Financeiro' : 'Redefina sua senha do Meu Financeiro';
    const instructions = confirmation
      ? 'Seu cadastro foi registrado. Entre na sua conta, abra Confirmar e-mail e informe o código abaixo. Ele vale por 30 minutos.'
      : 'Abra Esqueci minha senha e depois Já tenho um código. Informe seu e-mail, o código abaixo e a nova senha. O código vale por 30 minutos.';
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: config.EMAIL_FROM,
        to: [to],
        subject,
        text: `${instructions}\n\n${url.href}\n\nCódigo: ${code}\n\nSe você não solicitou este e-mail, ignore esta mensagem.`,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`Serviço de e-mail retornou HTTP ${response.status}`);
  };
}
