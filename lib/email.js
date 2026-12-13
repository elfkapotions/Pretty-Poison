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

function greetingFor(name, language = 'pt') {
  const cleanName = String(name || '').trim();
  if (language === 'en') return cleanName ? `Hello, ${cleanName}!` : 'Hello!';
  if (language === 'es') return cleanName ? `¡Hola, ${cleanName}!` : '¡Hola!';
  return cleanName ? `Olá, ${cleanName}!` : 'Olá!';
}

// Textos do e-mail de compra nos 3 idiomas da loja (pt/en/es), todos com a
// mesma estética do modelo em português. O idioma vem do pedido (idioma que
// a cliente usou na loja); sem idioma gravado, Stripe cai em inglês e Pix
// em português.
const ORDER_EMAIL_TEXT = {
  pt: {
    htmlLang: 'pt-BR',
    tagline: 'ÁUDIOS SUBLIMINARES',
    footer: 'Feito com muito carinho e dedicação por Elfka ♡',
    leadPix: 'Seu Pix foi confirmado e seu acesso já está liberado!',
    leadCard: 'Seu pagamento foi confirmado e seu acesso já está liberado!',
    subjectPlural: 'Pagamento confirmado — seus áudios Pretty Poison estão liberados',
    subjectSingular: 'Pagamento confirmado — seu áudio Pretty Poison está liberado',
    thanksPlural: 'Muito obrigada pela sua compra na <strong>Pretty Poison</strong>. Seus áudios já estão prontos para baixar, sem precisar enviar comprovante.',
    thanksSingular: 'Muito obrigada pela sua compra na <strong>Pretty Poison</strong>. Seu áudio já está pronto para baixar, sem precisar enviar comprovante.',
    thanksTextPlural: 'Muito obrigada pela sua compra na Pretty Poison. Seus áudios já estão prontos para baixar, sem precisar enviar comprovante.',
    thanksTextSingular: 'Muito obrigada pela sua compra na Pretty Poison. Seu áudio já está pronto para baixar, sem precisar enviar comprovante.',
    itemsPlural: 'Seus áudios liberados',
    itemsSingular: 'Seu áudio liberado',
    downloadInstruction: 'Toque no botão abaixo para baixar. O link desta página tem prazo e limite de downloads, então recomendamos guardar o arquivo depois de baixar.',
    downloadInstructionText: 'Toque no link abaixo para baixar. O link desta página tem prazo e limite de downloads, então recomendamos guardar o arquivo depois de baixar.',
    buttonPlural: 'Baixar meus áudios',
    buttonSingular: 'Baixar meu áudio',
    collectionName: 'Minha coleção',
    collectionHtml: (url) => `Guarde este e-mail com carinho. Você também pode acessar em <a href="${url}" style="color:#b8326b;font-weight:700;text-decoration:underline;">Minha coleção</a>, entrando com o mesmo e-mail usado na compra.`,
    collectionText: (url) => `\n\nVocê também pode acessar em Minha coleção, entrando com o mesmo e-mail usado na compra: ${url}`,
    keepEmail: 'Guarde este e-mail com carinho para voltar ao seu acesso.',
  },
  en: {
    htmlLang: 'en',
    tagline: 'SUBLIMINAL AUDIOS',
    footer: 'Made with lots of love and dedication by Elfka ♡',
    leadPix: 'Your payment was confirmed and your access is ready!',
    leadCard: 'Your payment was confirmed and your access is ready!',
    subjectPlural: 'Payment confirmed — your Pretty Poison audios are ready',
    subjectSingular: 'Payment confirmed — your Pretty Poison audio is ready',
    thanksPlural: 'Thank you so much for your purchase at <strong>Pretty Poison</strong>. Your audios are ready to download, no need to send any receipt.',
    thanksSingular: 'Thank you so much for your purchase at <strong>Pretty Poison</strong>. Your audio is ready to download, no need to send any receipt.',
    thanksTextPlural: 'Thank you so much for your purchase at Pretty Poison. Your audios are ready to download, no need to send any receipt.',
    thanksTextSingular: 'Thank you so much for your purchase at Pretty Poison. Your audio is ready to download, no need to send any receipt.',
    itemsPlural: 'Your unlocked audios',
    itemsSingular: 'Your unlocked audio',
    downloadInstruction: 'Tap the button below to download. This page link has an expiration and a download limit, so we recommend saving the file after downloading.',
    downloadInstructionText: 'Tap the link below to download. This page link has an expiration and a download limit, so we recommend saving the file after downloading.',
    buttonPlural: 'Download my audios',
    buttonSingular: 'Download my audio',
    collectionName: 'My collection',
    collectionHtml: (url) => `Keep this email with love. You can also access it in <a href="${url}" style="color:#b8326b;font-weight:700;text-decoration:underline;">My collection</a>, signing in with the same email used for the purchase.`,
    collectionText: (url) => `\n\nYou can also access it in My collection, signing in with the same email used for the purchase: ${url}`,
    keepEmail: 'Keep this email with love to come back to your access.',
  },
  es: {
    htmlLang: 'es',
    tagline: 'AUDIOS SUBLIMINALES',
    footer: 'Hecho con mucho cariño y dedicación por Elfka ♡',
    leadPix: '¡Tu pago fue confirmado y tu acceso ya está listo!',
    leadCard: '¡Tu pago fue confirmado y tu acceso ya está listo!',
    subjectPlural: 'Pago confirmado — tus audios de Pretty Poison están listos',
    subjectSingular: 'Pago confirmado — tu audio de Pretty Poison está listo',
    thanksPlural: 'Muchas gracias por tu compra en <strong>Pretty Poison</strong>. Tus audios ya están listos para descargar, sin necesidad de enviar comprobante.',
    thanksSingular: 'Muchas gracias por tu compra en <strong>Pretty Poison</strong>. Tu audio ya está listo para descargar, sin necesidad de enviar comprobante.',
    thanksTextPlural: 'Muchas gracias por tu compra en Pretty Poison. Tus audios ya están listos para descargar, sin necesidad de enviar comprobante.',
    thanksTextSingular: 'Muchas gracias por tu compra en Pretty Poison. Tu audio ya está listo para descargar, sin necesidad de enviar comprobante.',
    itemsPlural: 'Tus audios desbloqueados',
    itemsSingular: 'Tu audio desbloqueado',
    downloadInstruction: 'Toca el botón de abajo para descargar. El enlace de esta página tiene plazo y límite de descargas, así que te recomendamos guardar el archivo después de descargarlo.',
    downloadInstructionText: 'Toca el enlace de abajo para descargar. El enlace de esta página tiene plazo y límite de descargas, así que te recomendamos guardar el archivo después de descargarlo.',
    buttonPlural: 'Descargar mis audios',
    buttonSingular: 'Descargar mi audio',
    collectionName: 'Mi colección',
    collectionHtml: (url) => `Guarda este correo con cariño. También puedes acceder en <a href="${url}" style="color:#b8326b;font-weight:700;text-decoration:underline;">Mi colección</a>, entrando con el mismo correo usado en la compra.`,
    collectionText: (url) => `\n\nTambién puedes acceder en Mi colección, entrando con el mismo correo usado en la compra: ${url}`,
    keepEmail: 'Guarda este correo con cariño para volver a tu acceso.',
  },
};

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
  footerHtml = '', logoUrl = '', htmlLang = 'pt-BR',
  tagline = 'ÁUDIOS SUBLIMINARES',
  footerText = 'Feito com muito carinho e dedicação por Elfka ♡',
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
<html lang="${escapeHtml(htmlLang)}" xmlns="http://www.w3.org/1999/xhtml">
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
                <p style="margin:12px 0 0;color:#b8326b;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:11px;font-weight:600;letter-spacing:.32em;line-height:1.5;text-align:center;">—&nbsp; ${escapeHtml(tagline)} &nbsp;—</p>
                <h1 style="margin:34px 0 0;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:30px;font-weight:600;line-height:1.25;text-align:center;">${escapeHtml(greeting)}</h1>
                <p style="margin:20px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:21px;font-style:italic;line-height:1.55;text-align:center;">${escapeHtml(lead)}</p>
                ${bodyHtml}
                ${button}
                ${footerHtml}
                <p style="margin:34px 0 0;color:#9b6a7d;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;text-align:center;">${escapeHtml(footerText)}</p>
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
      const international = order?.payment?.provider === 'stripe'
        || order?.paymentMethod === 'stripe';
      const language = ORDER_EMAIL_TEXT[order?.language]
        ? order.language
        : (international ? 'en' : 'pt');
      const t = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(customerName, language);
      const plural = itemNames.length > 1;
      const confirmedText = international ? t.leadCard : t.leadPix;
      const subject = plural ? t.subjectPlural : t.subjectSingular;
      const itemsHtml = itemNames.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7fa" style="width:100%;margin:22px 0 0;border-collapse:separate;border:1px dashed #e8a7bf;border-radius:22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><tr><td bgcolor="#fff7fa" style="padding:18px 22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;text-align:center;"><strong style="color:#b8326b;">${plural ? t.itemsPlural : t.itemsSingular}</strong>${itemNames
          .map((name) => `<br>${escapeHtml(name)}`).join('')}</td></tr></table>`
        : '';
      const itemsText = itemNames.length
        ? `\n\n${plural ? t.itemsPlural : t.itemsSingular}:\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';
      const safeCollectionUrl = escapeHtml(collectionUrl || '');
      const collectionHtml = safeCollectionUrl
        ? paragraph(t.collectionHtml(safeCollectionUrl), 24)
        : paragraph(t.keepEmail, 24);
      const collectionText = collectionUrl ? t.collectionText(collectionUrl) : '';
      const buttonLabel = plural ? t.buttonPlural : t.buttonSingular;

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
          htmlLang: t.htmlLang,
          tagline: t.tagline,
          footerText: t.footer,
          bodyHtml: [
            paragraph(plural ? t.thanksPlural : t.thanksSingular, 22),
            itemsHtml,
            paragraph(t.downloadInstruction),
          ].join(''),
          buttonLabel,
          buttonUrl: downloadUrl,
          footerHtml: collectionHtml,
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${t.tagline} —\n\n${greeting}\n\n${confirmedText}\n\n${plural ? t.thanksTextPlural : t.thanksTextSingular}${itemsText}\n\n${t.downloadInstructionText}\n\n${buttonLabel}: ${downloadUrl}${collectionText}\n\n${t.keepEmail}\n\n${t.footer}`,
      });
    },
  };
}
