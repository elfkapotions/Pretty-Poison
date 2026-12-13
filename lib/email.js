// Adaptador opcional de e-mail via Brevo. Sem BREVO_API_KEY + EMAIL_FROM
// configurados, é no-op: compra/download e cadastro continuam funcionando.
// A chave fica somente no servidor e nunca aparece no conteúdo enviado.
const BREVO_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cleanEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function greetingFor(name) {
  const cleanName = String(name || '').trim();
  return cleanName ? `Olá, ${cleanName}!` : 'Olá!';
}

// Mesmo clima visual da loja, com CSS inline e fontes com fallback para
// funcionar nos clientes de e-mail: rosa/pastel, moldura tracejada,
// título serifado, botão preto arredondado e textos enxutos.
function prettyEmail({ preheader, title, bodyHtml, buttonLabel, buttonUrl, footerHtml = '' }) {
  const safeButtonUrl = escapeHtml(buttonUrl || '');
  const button = safeButtonUrl && buttonLabel
    ? `<p style="margin:26px 0 0;text-align:center;"><a href="${safeButtonUrl}" style="display:inline-block;background:#2f1d27;color:#ffffff;text-decoration:none;font-family:Poppins,Arial,sans-serif;font-size:15px;font-weight:600;border-radius:999px;padding:14px 26px;">${escapeHtml(buttonLabel)} ♥</a></p>`
    : '';
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:0;background:#fff0f5;color:#3d2430;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <main style="max-width:560px;margin:0 auto;padding:34px 18px;">
      <section style="background:#fffafc;border:1px dashed #e8a7bf;border-radius:28px;padding:34px 28px;box-shadow:0 12px 34px rgba(184,50,107,.10);">
        <p style="margin:0;text-align:center;color:#b8326b;font-family:Poppins,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;">✦ Pretty Poison ✦</p>
        <p style="margin:6px 0 0;text-align:center;color:#9b6a7d;font-family:Georgia,'Playfair Display',serif;font-size:14px;font-style:italic;">By Elfka</p>
        <h1 style="margin:22px 0 0;text-align:center;color:#3d2430;font-family:Georgia,'Playfair Display',serif;font-size:30px;font-weight:600;line-height:1.2;">${escapeHtml(title)}</h1>
        <div style="margin:18px 0 0;color:#5b3142;font-family:Poppins,Arial,sans-serif;font-size:15px;line-height:1.65;">${bodyHtml}</div>
        ${button}
        ${footerHtml}
        <p style="margin:30px 0 0;text-align:center;color:#b98a9b;font-family:Poppins,Arial,sans-serif;font-size:12px;line-height:1.6;">Feito com muito carinho e dedicação por Elfka ♡</p>
      </section>
    </main>
  </body>
</html>`;
}

export function createEmailAdapter(env = process.env, fetchFn = fetch) {
  const apiKey = String(env.BREVO_API_KEY || '').trim();
  const from = cleanEmail(env.EMAIL_FROM);
  const fromName = String(env.EMAIL_FROM_NAME || 'Pretty Poison').trim() || 'Pretty Poison';
  const enabled = Boolean(apiKey && isEmail(from));

  async function send({ toEmail, toName, subject, htmlContent, textContent, tags }) {
    if (!enabled) return { sent: false, reason: 'email_not_configured' };
    const recipient = cleanEmail(toEmail);
    if (!isEmail(recipient)) return { sent: false, reason: 'invalid_recipient' };
    let response;
    try {
      response = await fetchFn(BREVO_EMAIL_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          sender: { email: from, name: fromName },
          to: [{ email: recipient, ...(toName ? { name: String(toName).trim() } : {}) }],
          subject,
          htmlContent,
          textContent,
          tags,
        }),
      });
    } catch {
      return { sent: false, reason: 'email_provider_unavailable' };
    }
    if (!response.ok) {
      return { sent: false, reason: 'email_provider_error', status: response.status };
    }
    return { sent: true, status: response.status };
  }

  return {
    enabled,

    async sendAccountConfirmation({ account, confirmationUrl }) {
      const greeting = greetingFor(account?.name);
      return send({
        toEmail: account?.email,
        toName: account?.name,
        subject: 'Confirme seu e-mail — Pretty Poison',
        tags: ['pretty-poison', 'account-confirmation'],
        htmlContent: prettyEmail({
          preheader: 'Confirme seu e-mail para abrir sua Minha coleção.',
          title: 'Confirme seu e-mail ♡',
          bodyHtml: `<p style="margin:0;">${escapeHtml(greeting)} Sua conta Pretty Poison foi criada.</p><p style="margin:12px 0 0;">Toque no botão para confirmar este e-mail e liberar sua <strong>Minha coleção</strong>. O link vale por 24 horas.</p>`,
          buttonLabel: 'Confirmar meu e-mail',
          buttonUrl: confirmationUrl,
          footerHtml: '<p style="margin:20px 0 0;text-align:center;color:#9b6a7d;font-size:13px;">Se você não criou esta conta, é só ignorar este e-mail.</p>',
        }),
        textContent: `${greeting}\n\nSua conta Pretty Poison foi criada. Confirme este e-mail para liberar sua Minha coleção. O link vale por 24 horas.\n\nConfirmar meu e-mail: ${confirmationUrl}\n\nSe você não criou esta conta, é só ignorar este e-mail.`,
      });
    },

    async sendWelcome({ account, collectionUrl }) {
      const greeting = greetingFor(account?.name);
      return send({
        toEmail: account?.email,
        toName: account?.name,
        subject: 'Bem-vinda à Pretty Poison ♡',
        tags: ['pretty-poison', 'account-welcome'],
        htmlContent: prettyEmail({
          preheader: 'Seu e-mail foi confirmado. Sua Minha coleção está liberada.',
          title: 'Bem-vinda ♡',
          bodyHtml: `<p style="margin:0;">${escapeHtml(greeting)} Seu e-mail foi confirmado.</p><p style="margin:12px 0 0;">Agora seus áudios comprados ficam guardados na sua <strong>Minha coleção</strong>, para baixar quando quiser.</p>`,
          buttonLabel: 'Abrir minha coleção',
          buttonUrl: collectionUrl,
        }),
        textContent: `${greeting}\n\nSeu e-mail foi confirmado. Agora seus áudios comprados ficam guardados na sua Minha coleção, para baixar quando quiser.\n\nAbrir minha coleção: ${collectionUrl}`,
      });
    },

    async sendOrderPaid({ order, downloadUrl, collectionUrl }) {
      const customerName = String(order?.customer?.name || '').trim();
      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const greeting = greetingFor(customerName);
      const subject = itemNames.length > 1
        ? 'Pagamento confirmado — seus áudios Pretty Poison estão liberados'
        : 'Pagamento confirmado — seu áudio Pretty Poison está liberado';
      const itemsHtml = itemNames.length
        ? `<ul style="margin:16px 0 0;padding-left:22px;">${itemNames
          .map((name) => `<li style="margin:6px 0;">${escapeHtml(name)}</li>`).join('')}</ul>`
        : '';
      const itemsText = itemNames.length
        ? `\n\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';
      const safeCollectionUrl = escapeHtml(collectionUrl || '');
      const collectionHtml = safeCollectionUrl
        ? `<p style="margin:20px 0 0;text-align:center;">Você também pode acessar pela <a href="${safeCollectionUrl}" style="color:#b8326b;font-weight:700;">Minha coleção</a>.</p>`
        : '';
      const collectionText = collectionUrl ? `\n\nMinha coleção: ${collectionUrl}` : '';

      return send({
        toEmail: order?.customer?.email,
        toName: customerName,
        subject,
        tags: ['pretty-poison', 'order-paid'],
        htmlContent: prettyEmail({
          preheader: 'Seu Pix foi confirmado e seu acesso já está liberado.',
          title: 'Pagamento confirmado ♡',
          bodyHtml: `<p style="margin:0;">${escapeHtml(greeting)} Seu Pix foi confirmado e seu acesso já está liberado.</p>${itemsHtml}`,
          buttonLabel: 'Baixar meu áudio',
          buttonUrl: downloadUrl,
          footerHtml: collectionHtml,
        }),
        textContent: `${greeting}\n\nSeu Pix foi confirmado e seu acesso Pretty Poison já está liberado.${itemsText}\n\nBaixar meu áudio: ${downloadUrl}${collectionText}`,
      });
    },
  };
}
