// Adaptador opcional de e-mail via Brevo. Sem BREVO_API_KEY + EMAIL_FROM
// configurados, é no-op: a compra continua sendo liberada normalmente pela
// tela de confirmação e pela Minha coleção. A chave fica somente no servidor.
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

export function createEmailAdapter(env = process.env, fetchFn = fetch) {
  const apiKey = String(env.BREVO_API_KEY || '').trim();
  const from = cleanEmail(env.EMAIL_FROM);
  const fromName = String(env.EMAIL_FROM_NAME || 'Pretty Poison').trim() || 'Pretty Poison';
  const enabled = Boolean(apiKey && isEmail(from));

  return {
    enabled,
    async sendOrderPaid({ order, downloadUrl, collectionUrl }) {
      if (!enabled) return { sent: false, reason: 'email_not_configured' };

      const customerName = String(order?.customer?.name || '').trim();
      const customerEmail = cleanEmail(order?.customer?.email);
      if (!isEmail(customerEmail)) return { sent: false, reason: 'invalid_recipient' };

      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const greeting = customerName ? `Olá, ${customerName}!` : 'Olá!';
      const subject = itemNames.length > 1
        ? 'Pagamento confirmado — seus áudios Pretty Poison estão liberados'
        : 'Pagamento confirmado — seu áudio Pretty Poison está liberado';
      const safeDownloadUrl = escapeHtml(downloadUrl);
      const safeCollectionUrl = escapeHtml(collectionUrl || '');
      const itemsHtml = itemNames.length
        ? `<ul style="margin:16px 0;padding-left:22px;color:#5b3142;">${itemNames
          .map((name) => `<li style="margin:6px 0;">${escapeHtml(name)}</li>`).join('')}</ul>`
        : '';
      const itemsText = itemNames.length
        ? `\n\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';
      const collectionHtml = safeCollectionUrl
        ? `<p style="margin:18px 0 0;color:#5b3142;">Você também pode acessar pela <a href="${safeCollectionUrl}" style="color:#b8326b;font-weight:700;">Minha coleção</a>.</p>`
        : '';
      const collectionText = collectionUrl
        ? `\n\nMinha coleção: ${collectionUrl}`
        : '';

      const htmlContent = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;background:#fff5f8;font-family:Arial,sans-serif;color:#3d2430;">
    <main style="max-width:560px;margin:0 auto;padding:32px 18px;">
      <section style="background:#ffffff;border:1px solid #f3c6d6;border-radius:24px;padding:30px 26px;">
        <p style="margin:0 0 8px;color:#b8326b;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;">Pretty Poison</p>
        <h1 style="margin:0;color:#3d2430;font-size:26px;line-height:1.25;">Pagamento confirmado ♡</h1>
        <p style="margin:18px 0 0;color:#5b3142;line-height:1.6;">${escapeHtml(greeting)} Seu Pix foi confirmado e seu acesso já está liberado.</p>
        ${itemsHtml}
        <p style="margin:24px 0 0;">
          <a href="${safeDownloadUrl}" style="display:inline-block;background:#2f1d27;color:#ffffff;text-decoration:none;font-weight:700;border-radius:999px;padding:13px 22px;">Baixar meu áudio</a>
        </p>
        ${collectionHtml}
      </section>
    </main>
  </body>
</html>`;
      const textContent = `${greeting}\n\nSeu Pix foi confirmado e seu acesso Pretty Poison já está liberado.${itemsText}\n\nBaixar meu áudio: ${downloadUrl}${collectionText}`;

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
            to: [{ email: customerEmail, ...(customerName ? { name: customerName } : {}) }],
            subject,
            htmlContent,
            textContent,
            tags: ['pretty-poison', 'order-paid'],
          }),
        });
      } catch {
        return { sent: false, reason: 'email_provider_unavailable' };
      }

      if (!response.ok) {
        return { sent: false, reason: 'email_provider_error', status: response.status };
      }
      return { sent: true, status: response.status };
    },
  };
}
