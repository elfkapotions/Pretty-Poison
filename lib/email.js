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

function logoUrlFor(publicBaseUrl) {
  try {
    const base = new URL(String(publicBaseUrl || '').trim());
    if (!['http:', 'https:'].includes(base.protocol)) return '';
    return new URL('/api/logo.png', base).toString();
  } catch {
    return '';
  }
}

function paragraph(html, marginTop = 14) {
  return `<p style="margin:${marginTop}px 0 0;color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.75;text-align:center;">${html}</p>`;
}

// Visual detalhado no clima do e-mail de novidades da Pretty Poison:
// fundo rosa/lilás, cartão rosa clarinho, logo, cabeçalho serifado,
// frase principal em itálico e botão preto arredondado.
//
// Modo noturno: as metas "light only" pedem para o Gmail de contas Google
// manter o desenho claro. Como nem todo aplicativo obedece, os fundos
// também usam bgcolor + degradê da mesma cor (degradê é tratado como
// imagem e costuma escapar da inversão) e todo texto tem cor explícita,
// para continuar legível mesmo se algum cliente escurecer o fundo.
function prettyEmail({
  preheader, greeting, lead, bodyHtml, buttonLabel, buttonUrl,
  footerHtml = '', logoUrl = '',
}) {
  const safeButtonUrl = escapeHtml(buttonUrl || '');
  const safeLogoUrl = escapeHtml(logoUrl || '');
  const logo = safeLogoUrl
    ? `<tr><td align="center" bgcolor="#fff1f6" style="padding:34px 30px 0;background-color:#fff1f6;background-image:linear-gradient(#fff1f6,#fff1f6);color:#3d2430;"><img src="${safeLogoUrl}" width="84" height="80" alt="Pretty Poison" style="display:block;width:84px;height:80px;margin:0 auto;border:0;outline:none;text-decoration:none;"></td></tr>`
    : '';
  const button = safeButtonUrl && buttonLabel
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 0;border-collapse:separate;"><tr><td align="center" bgcolor="#2f1d27" style="border-radius:999px;background-color:#2f1d27;background-image:linear-gradient(#2f1d27,#2f1d27);"><a href="${safeButtonUrl}" style="display:inline-block;padding:16px 30px;color:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;letter-spacing:.04em;line-height:1.3;text-decoration:none;text-transform:uppercase;">♥&nbsp;&nbsp;${escapeHtml(buttonLabel)}</a></td></tr></table>`
    : '';

  return `<!doctype html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light only">
    <title>Pretty Poison</title>
    <style>
      :root { color-scheme: light only; supported-color-schemes: light only; }
      body { margin:0 !important; padding:0 !important; }
      img { -ms-interpolation-mode:bicubic; }
      [data-ogsc] .pp-card, [data-ogsb] .pp-card { background-color:#fff1f6 !important; background-image:linear-gradient(#fff1f6,#fff1f6) !important; }
      [data-ogsc] .pp-text, [data-ogsb] .pp-text { color:#3d2430 !important; }
    </style>
  </head>
  <body bgcolor="#f7c8dc" style="margin:0;padding:0;background-color:#f7c8dc;background-image:linear-gradient(135deg,#f9c5d8,#e9d5ff);color:#3d2430;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7c8dc" style="width:100%;border-collapse:collapse;background-color:#f7c8dc;background-image:linear-gradient(135deg,#f9c5d8,#e9d5ff);">
      <tr>
        <td align="center" bgcolor="#f7c8dc" style="padding:28px 14px;background-color:#f7c8dc;background-image:linear-gradient(135deg,#f9c5d8,#e9d5ff);color:#3d2430;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff1f6" class="pp-card" style="width:100%;max-width:600px;border-collapse:separate;border:1px solid #f3bfd4;border-radius:36px;background-color:#fff1f6;background-image:linear-gradient(#fff1f6,#fff1f6);box-shadow:0 14px 38px rgba(184,50,107,.14);">
            ${logo}
            <tr>
              <td align="center" bgcolor="#fff1f6" class="pp-card pp-text" style="padding:${logo ? '16px' : '38px'} 34px 38px;background-color:#fff1f6;background-image:linear-gradient(#fff1f6,#fff1f6);color:#3d2430;">
                <p style="margin:0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:34px;font-weight:600;letter-spacing:.08em;line-height:1.15;text-align:center;">PRETTY POISON</p>
                <p style="margin:8px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:17px;font-style:italic;line-height:1.4;text-align:center;">By Elfka</p>
                <p style="margin:12px 0 0;color:#b8326b;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:11px;font-weight:600;letter-spacing:.32em;line-height:1.5;text-align:center;">—&nbsp; ÁUDIOS SUBLIMINARES &nbsp;—</p>
                <h1 style="margin:34px 0 0;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:30px;font-weight:600;line-height:1.25;text-align:center;">${escapeHtml(greeting)}</h1>
                <p style="margin:20px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:21px;font-style:italic;line-height:1.55;text-align:center;">${escapeHtml(lead)}</p>
                ${bodyHtml}
                ${button}
                ${footerHtml}
                <p style="margin:34px 0 0;color:#9b6a7d;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;text-align:center;">Feito com muito carinho e dedicação por Elfka ♡</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function createEmailAdapter(env = process.env, fetchFn = fetch) {
  const apiKey = String(env.BREVO_API_KEY || '').trim();
  const from = cleanEmail(env.EMAIL_FROM);
  const fromName = String(env.EMAIL_FROM_NAME || 'Pretty Poison').trim() || 'Pretty Poison';
  const logoUrl = logoUrlFor(env.PUBLIC_BASE_URL);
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
          preheader: 'Confirme seu e-mail para abrir a sua coleção.',
          greeting,
          lead: 'Recebemos seu cadastro e estamos quase lá!',
          logoUrl,
          bodyHtml: [
            paragraph('Sua conta na <strong>Pretty Poison</strong> foi criada com este e-mail. Para concluir o cadastro e liberar a sua <strong>coleção</strong>, basta tocar no botão abaixo:', 22),
            paragraph('Depois da confirmação, os áudios comprados com este mesmo e-mail ficam guardados na sua coleção, para você baixar quando quiser.'),
            paragraph('Este link de confirmação vale por <strong>24 horas</strong>.'),
          ].join(''),
          buttonLabel: 'Confirmar meu e-mail',
          buttonUrl: confirmationUrl,
          footerHtml: paragraph('Se você não criou esta conta, é só ignorar este e-mail. Nenhuma confirmação será feita sem tocar no botão.', 24),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ÁUDIOS SUBLIMINARES —\n\n${greeting}\n\nRecebemos seu cadastro e estamos quase lá!\n\nSua conta na Pretty Poison foi criada com este e-mail. Para concluir o cadastro e liberar a sua coleção, confirme pelo link abaixo. Depois da confirmação, os áudios comprados com este mesmo e-mail ficam guardados na sua coleção, para você baixar quando quiser.\n\nEste link de confirmação vale por 24 horas.\n\nConfirmar meu e-mail: ${confirmationUrl}\n\nSe você não criou esta conta, é só ignorar este e-mail. Nenhuma confirmação será feita sem abrir o link e confirmar.\n\nFeito com muito carinho e dedicação por Elfka ♡`,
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
          preheader: 'Seu e-mail foi confirmado. A sua coleção está liberada.',
          greeting,
          lead: 'Seu e-mail foi confirmado. Bem-vinda à Pretty Poison!',
          logoUrl,
          bodyHtml: [
            paragraph('Agora a sua <strong>coleção</strong> está liberada. Os áudios comprados com este e-mail ficam guardados nela, para você baixar quando quiser, sem precisar procurar links antigos.', 22),
            paragraph('Para entrar depois, é só usar o <strong>mesmo e-mail e a senha</strong> que você cadastrou na loja.'),
            paragraph('Será um prazer ter você por aqui!'),
          ].join(''),
          buttonLabel: 'Abrir minha coleção',
          buttonUrl: collectionUrl,
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ÁUDIOS SUBLIMINARES —\n\n${greeting}\n\nSeu e-mail foi confirmado. Bem-vinda à Pretty Poison!\n\nAgora a sua coleção está liberada. Os áudios comprados com este e-mail ficam guardados nela, para você baixar quando quiser, sem precisar procurar links antigos.\n\nPara entrar depois, é só usar o mesmo e-mail e a senha que você cadastrou na loja.\n\nAbrir minha coleção: ${collectionUrl}\n\nSerá um prazer ter você por aqui!\n\nFeito com muito carinho e dedicação por Elfka ♡`,
      });
    },

    async sendOrderPaid({ order, downloadUrl, collectionUrl }) {
      const customerName = String(order?.customer?.name || '').trim();
      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const greeting = greetingFor(customerName);
      const plural = itemNames.length > 1;
      const international = order?.payment?.provider === 'stripe';
      const confirmedText = international
        ? 'Your payment was confirmed and your access is ready!'
        : 'Seu Pix foi confirmado e seu acesso já está liberado!';
      const subject = plural
        ? 'Pagamento confirmado — seus áudios Pretty Poison estão liberados'
        : 'Pagamento confirmado — seu áudio Pretty Poison está liberado';
      const itemsHtml = itemNames.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7fa" style="width:100%;margin:22px 0 0;border-collapse:separate;border:1px dashed #e8a7bf;border-radius:22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><tr><td bgcolor="#fff7fa" style="padding:18px 22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;text-align:center;"><strong style="color:#b8326b;">${plural ? 'Seus áudios liberados' : 'Seu áudio liberado'}</strong>${itemNames
          .map((name) => `<br>${escapeHtml(name)}`).join('')}</td></tr></table>`
        : '';
      const itemsText = itemNames.length
        ? `\n\n${plural ? 'Seus áudios liberados' : 'Seu áudio liberado'}:\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';
      const safeCollectionUrl = escapeHtml(collectionUrl || '');
      const collectionHtml = safeCollectionUrl
        ? paragraph(`Guarde este e-mail com carinho. Você também pode acessar em <a href="${safeCollectionUrl}" style="color:#b8326b;font-weight:700;text-decoration:underline;">Minha coleção</a>, entrando com o mesmo e-mail usado na compra.`, 24)
        : paragraph('Guarde este e-mail com carinho para voltar ao seu acesso.', 24);
      const collectionText = collectionUrl
        ? `\n\nVocê também pode acessar em Minha coleção, entrando com o mesmo e-mail usado na compra: ${collectionUrl}`
        : '';

      return send({
        toEmail: order?.customer?.email,
        toName: customerName,
        subject,
        tags: ['pretty-poison', 'order-paid'],
        htmlContent: prettyEmail({
          preheader: confirmedText,
          greeting,
          lead: confirmedText,
          logoUrl,
          bodyHtml: [
            paragraph(`Muito obrigada pela sua compra na <strong>Pretty Poison</strong>. ${plural ? 'Seus áudios já estão prontos' : 'Seu áudio já está pronto'} para baixar, sem precisar enviar comprovante.`, 22),
            itemsHtml,
            paragraph('Toque no botão abaixo para baixar. O link desta página tem prazo e limite de downloads, então recomendamos guardar o arquivo depois de baixar.'),
          ].join(''),
          buttonLabel: plural ? 'Baixar meus áudios' : 'Baixar meu áudio',
          buttonUrl: downloadUrl,
          footerHtml: collectionHtml,
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ÁUDIOS SUBLIMINARES —\n\n${greeting}\n\n${confirmedText}\n\nMuito obrigada pela sua compra na Pretty Poison. ${plural ? 'Seus áudios já estão prontos' : 'Seu áudio já está pronto'} para baixar, sem precisar enviar comprovante.${itemsText}\n\nToque no link abaixo para baixar. O link desta página tem prazo e limite de downloads, então recomendamos guardar o arquivo depois de baixar.\n\n${plural ? 'Baixar meus áudios' : 'Baixar meu áudio'}: ${downloadUrl}${collectionText}\n\nGuarde este e-mail com carinho para voltar ao seu acesso.\n\nFeito com muito carinho e dedicação por Elfka ♡`,
      });
    },
  };
}
