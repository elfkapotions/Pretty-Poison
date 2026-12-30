// Adaptador opcional de e-mail via Brevo. Sem BREVO_API_KEY + EMAIL_FROM
// configurados, é no-op: compra/download e cadastro continuam funcionando.
// A chave fica somente no servidor e nunca aparece no conteúdo enviado.
import { qrPngBase64 } from './qrcode.js';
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
    nota:{titulo:'Resumo do pedido',cliente:'Cliente',email:'E-mail',data:'Data',horario:'Horário',produto:'Produto',subtotal:'Subtotal',cupom:'Cupom',naoUsou:'Não usou',desconto:'Desconto',total:'Total',pagamento:'Pagamento',cartao:'Cartão',status:'Status',pago:'Pago ✓',obrigada:'Obrigada pela sua compra',presente:'Presente',presenteadoPor:'Presenteado por',presentePara:'Presente para',adicionado:'Adicionado à sua coleção',liberado:'Liberado ✓',aproveite:'Aproveite seu áudio',frase:'Feito para os desejos que só você conhece'},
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
    nota:{titulo:'Order summary',cliente:'Customer',email:'Email',data:'Date',horario:'Time',produto:'Product',subtotal:'Subtotal',cupom:'Coupon',naoUsou:'Not used',desconto:'Discount',total:'Total',pagamento:'Payment',cartao:'Card',status:'Status',pago:'Paid ✓',obrigada:'Thank you for your purchase',presente:'Gift',presenteadoPor:'Gift from',presentePara:'Gift for',adicionado:'Added to your collection',liberado:'Ready ✓',aproveite:'Enjoy your audio',frase:'Made for the wishes only you know'},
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
    nota:{titulo:'Resumen del pedido',cliente:'Cliente',email:'Correo',data:'Fecha',horario:'Hora',produto:'Producto',subtotal:'Subtotal',cupom:'Cupón',naoUsou:'No usó',desconto:'Descuento',total:'Total',pagamento:'Pago',cartao:'Tarjeta',status:'Estado',pago:'Pagado ✓',obrigada:'Gracias por tu compra',presente:'Regalo',presenteadoPor:'Regalo de',presentePara:'Regalo para',adicionado:'Añadido a tu colección',liberado:'Listo ✓',aproveite:'Disfruta tu audio',frase:'Hecho para los deseos que solo tú conoces'},
  },
};

// E-mails de conta (confirmação e boas-vindas) nos 3 idiomas, mesma estética.
const ACCOUNT_EMAIL_TEXT = {
  pt: {
    confirmSubject: 'Confirme seu e-mail — Pretty Poison',
    confirmPreheader: 'Confirme seu e-mail para abrir a sua coleção.',
    confirmLead: 'Recebemos seu cadastro e estamos quase lá!',
    confirmBody1: 'Sua conta na <strong>Pretty Poison</strong> foi criada com este e-mail. Para concluir o cadastro e liberar a sua <strong>coleção</strong>, basta tocar no botão abaixo:',
    confirmBody2: 'Depois da confirmação, os áudios comprados com este mesmo e-mail ficam guardados na sua coleção, para você baixar quando quiser.',
    confirmBody3: 'Este link de confirmação vale por <strong>24 horas</strong>.',
    confirmText1: 'Sua conta na Pretty Poison foi criada com este e-mail. Para concluir o cadastro e liberar a sua coleção, confirme pelo link abaixo. Depois da confirmação, os áudios comprados com este mesmo e-mail ficam guardados na sua coleção, para você baixar quando quiser.',
    confirmButton: 'Confirmar meu e-mail',
    confirmFooter: 'Se você não criou esta conta, é só ignorar este e-mail. Nenhuma confirmação será feita sem tocar no botão.',
    resetSubject: 'Trocar sua senha — Pretty Poison',
    resetPreheader: 'Toque no botão para criar uma senha nova.',
    resetLead: 'Você pediu para trocar a sua senha.',
    resetBody1: 'Sem problema! Para criar uma <strong>senha nova</strong> da sua conta na <strong>Pretty Poison</strong>, basta tocar no botão abaixo:',
    resetBody2: 'Este link vale por <strong>1 hora</strong> e só pode ser usado uma vez. Depois de trocar a senha, você já entra direto na sua coleção.',
    resetText1: 'Você pediu para trocar a sua senha. Para criar uma senha nova da sua conta na Pretty Poison, use o link abaixo. Ele vale por 1 hora e só pode ser usado uma vez.',
    resetButton: 'Criar senha nova',
    resetFooter: 'Se você não pediu para trocar a senha, é só ignorar este e-mail. A sua senha continua a mesma.',
    welcomeSubject: 'Bem-vindo(a) à Pretty Poison ♡',
    welcomePreheader: 'Seu e-mail foi confirmado. A sua coleção está liberada.',
    welcomeLead: 'Seu e-mail foi confirmado. Bem-vindo(a) à Pretty Poison!',
    welcomeBody1: 'Agora a sua <strong>coleção</strong> está liberada. Os áudios comprados com este e-mail ficam guardados nela, para você baixar quando quiser, sem precisar procurar links antigos.',
    welcomeBody2: 'Para entrar depois, é só usar o <strong>mesmo e-mail e a senha</strong> que você cadastrou na loja.',
    welcomeBody3: 'Será um prazer ter você por aqui!',
    welcomeText1: 'Agora a sua coleção está liberada. Os áudios comprados com este e-mail ficam guardados nela, para você baixar quando quiser, sem precisar procurar links antigos. Para entrar depois, é só usar o mesmo e-mail e a senha que você cadastrou na loja.',
    welcomeButton: 'Abrir minha coleção',
  },
  en: {
    confirmSubject: 'Confirm your email — Pretty Poison',
    confirmPreheader: 'Confirm your email to open your collection.',
    confirmLead: 'We received your sign-up and we are almost there!',
    confirmBody1: 'Your <strong>Pretty Poison</strong> account was created with this email. To finish signing up and unlock your <strong>collection</strong>, just tap the button below:',
    confirmBody2: 'After confirmation, audios bought with this same email are kept in your collection, so you can download them whenever you like.',
    confirmBody3: 'This confirmation link is valid for <strong>24 hours</strong>.',
    confirmText1: 'Your Pretty Poison account was created with this email. To finish signing up and unlock your collection, confirm using the link below. After confirmation, audios bought with this same email are kept in your collection, so you can download them whenever you like.',
    confirmButton: 'Confirm my email',
    confirmFooter: 'If you did not create this account, just ignore this email. Nothing will be confirmed without tapping the button.',
    resetSubject: 'Reset your password — Pretty Poison',
    resetPreheader: 'Tap the button to create a new password.',
    resetLead: 'You asked to reset your password.',
    resetBody1: 'No problem! To create a <strong>new password</strong> for your <strong>Pretty Poison</strong> account, just tap the button below:',
    resetBody2: 'This link is valid for <strong>1 hour</strong> and can only be used once. After resetting, you will go straight into your collection.',
    resetText1: 'You asked to reset your password. To create a new password for your Pretty Poison account, use the link below. It is valid for 1 hour and can only be used once.',
    resetButton: 'Create new password',
    resetFooter: 'If you did not ask to reset your password, just ignore this email. Your password stays the same.',
    welcomeSubject: 'Welcome to Pretty Poison ♡',
    welcomePreheader: 'Your email was confirmed. Your collection is unlocked.',
    welcomeLead: 'Your email was confirmed. Welcome to Pretty Poison!',
    welcomeBody1: 'Your <strong>collection</strong> is now unlocked. Audios bought with this email are kept in it, so you can download them whenever you like, without looking for old links.',
    welcomeBody2: 'To sign in later, just use the <strong>same email and password</strong> you registered in the shop.',
    welcomeBody3: 'It will be a pleasure to have you here!',
    welcomeText1: 'Your collection is now unlocked. Audios bought with this email are kept in it, so you can download them whenever you like, without looking for old links. To sign in later, just use the same email and password you registered in the shop.',
    welcomeButton: 'Open my collection',
  },
  es: {
    confirmSubject: 'Confirma tu correo — Pretty Poison',
    confirmPreheader: 'Confirma tu correo para abrir tu colección.',
    confirmLead: '¡Recibimos tu registro y ya casi estamos!',
    confirmBody1: 'Tu cuenta de <strong>Pretty Poison</strong> fue creada con este correo. Para completar el registro y desbloquear tu <strong>colección</strong>, solo toca el botón de abajo:',
    confirmBody2: 'Después de la confirmación, los audios comprados con este mismo correo quedan guardados en tu colección, para que los descargues cuando quieras.',
    confirmBody3: 'Este enlace de confirmación es válido por <strong>24 horas</strong>.',
    confirmText1: 'Tu cuenta de Pretty Poison fue creada con este correo. Para completar el registro y desbloquear tu colección, confirma con el enlace de abajo. Después de la confirmación, los audios comprados con este mismo correo quedan guardados en tu colección, para que los descargues cuando quieras.',
    confirmButton: 'Confirmar mi correo',
    confirmFooter: 'Si no creaste esta cuenta, solo ignora este correo. No se confirmará nada sin tocar el botón.',
    resetSubject: 'Cambiar tu contraseña — Pretty Poison',
    resetPreheader: 'Toca el botón para crear una contraseña nueva.',
    resetLead: 'Pediste cambiar tu contraseña.',
    resetBody1: '¡Sin problema! Para crear una <strong>contraseña nueva</strong> de tu cuenta de <strong>Pretty Poison</strong>, solo toca el botón de abajo:',
    resetBody2: 'Este enlace es válido por <strong>1 hora</strong> y solo puede usarse una vez. Después de cambiarla, entrarás directo a tu colección.',
    resetText1: 'Pediste cambiar tu contraseña. Para crear una contraseña nueva de tu cuenta de Pretty Poison, usa el enlace de abajo. Es válido por 1 hora y solo puede usarse una vez.',
    resetButton: 'Crear contraseña nueva',
    resetFooter: 'Si no pediste cambiar tu contraseña, solo ignora este correo. Tu contraseña sigue siendo la misma.',
    welcomeSubject: 'Bienvenido(a) a Pretty Poison ♡',
    welcomePreheader: 'Tu correo fue confirmado. Tu colección está desbloqueada.',
    welcomeLead: 'Tu correo fue confirmado. ¡Bienvenido(a) a Pretty Poison!',
    welcomeBody1: 'Ahora tu <strong>colección</strong> está desbloqueada. Los audios comprados con este correo quedan guardados en ella, para que los descargues cuando quieras, sin buscar enlaces antiguos.',
    welcomeBody2: 'Para entrar después, solo usa el <strong>mismo correo y la contraseña</strong> que registraste en la tienda.',
    welcomeBody3: '¡Será un placer tenerte por aquí!',
    welcomeText1: 'Ahora tu colección está desbloqueada. Los audios comprados con este correo quedan guardados en ella, para que los descargues cuando quieras, sin buscar enlaces antiguos. Para entrar después, solo usa el mismo correo y la contraseña que registraste en la tienda.',
    welcomeButton: 'Abrir mi colección',
  },
};


// E-mail enviado quando a cliente gera um Pix (antes do pagamento), no
// mesmo clima do "Pague com Pix" do Mercado Pago, mas com a identidade e
// as cores claras travadas dos outros e-mails da loja.
const PIX_EMAIL_TEXT = {
  pt: {
    locale: 'pt-BR',
    subject: (total) => `Pague com Pix: ${total} — Pretty Poison`,
    preheader: 'Seu Pix foi gerado. Pague pelo aplicativo do seu banco.',
    lead: 'Faça o pagamento a Pretty Poison',
    intro: 'Seu Pix foi gerado na <strong>Pretty Poison</strong>. É só pagar pelo aplicativo do seu banco para liberar seu acesso automaticamente, sem enviar comprovante.',
    introText: 'Seu Pix foi gerado na Pretty Poison. É só pagar pelo aplicativo do seu banco para liberar seu acesso automaticamente, sem enviar comprovante.',
    payLabel: 'Pague',
    itemsPlural: 'Seus áudios',
    itemsSingular: 'Seu áudio',
    steps: [
      'Abra o aplicativo do seu banco ou de pagamentos.',
      'Busque a opção de pagar com Pix.',
      'Copie e cole o código abaixo.',
    ],
    codeLabel: 'Código Pix copia e cola',
    expires: (when) => `Este Pix vale até <strong>${when}</strong>.`,
    expiresText: (when) => `Este Pix vale até ${when}.`,
    after: 'Assim que o pagamento for confirmado, seu acesso é liberado automaticamente e você recebe outro e-mail com o link para baixar. Se você já pagou, pode ignorar este e-mail.',
    button: 'Abrir meu pedido',
  },
  en: {
    locale: 'en-US',
    subject: (total) => `Pay with Pix: ${total} — Pretty Poison`,
    preheader: 'Your Pix was created. Pay through your bank app.',
    lead: 'Make your payment to Pretty Poison',
    intro: 'Your Pix was created at <strong>Pretty Poison</strong>. Just pay through your bank app to unlock your access automatically, with no need to send a receipt.',
    introText: 'Your Pix was created at Pretty Poison. Just pay through your bank app to unlock your access automatically, with no need to send a receipt.',
    payLabel: 'Pay',
    itemsPlural: 'Your audios',
    itemsSingular: 'Your audio',
    steps: [
      'Open your bank or payments app.',
      'Look for the option to pay with Pix.',
      'Copy and paste the code below.',
    ],
    codeLabel: 'Pix copy-and-paste code',
    expires: (when) => `This Pix is valid until <strong>${when}</strong>.`,
    expiresText: (when) => `This Pix is valid until ${when}.`,
    after: 'As soon as your payment is confirmed, your access is unlocked automatically and you will receive another email with your download link. If you already paid, you can ignore this email.',
    button: 'Open my order',
  },
  es: {
    locale: 'es-ES',
    subject: (total) => `Paga con Pix: ${total} — Pretty Poison`,
    preheader: 'Tu Pix fue generado. Paga desde la aplicación de tu banco.',
    lead: 'Haz tu pago a Pretty Poison',
    intro: 'Tu Pix fue generado en <strong>Pretty Poison</strong>. Solo paga desde la aplicación de tu banco para desbloquear tu acceso automáticamente, sin enviar comprobante.',
    introText: 'Tu Pix fue generado en Pretty Poison. Solo paga desde la aplicación de tu banco para desbloquear tu acceso automáticamente, sin enviar comprobante.',
    payLabel: 'Paga',
    itemsPlural: 'Tus audios',
    itemsSingular: 'Tu audio',
    steps: [
      'Abre la aplicación de tu banco o de pagos.',
      'Busca la opción de pagar con Pix.',
      'Copia y pega el código de abajo.',
    ],
    codeLabel: 'Código Pix para copiar y pegar',
    expires: (when) => `Este Pix es válido hasta el <strong>${when}</strong>.`,
    expiresText: (when) => `Este Pix es válido hasta el ${when}.`,
    after: 'En cuanto se confirme tu pago, tu acceso se desbloquea automáticamente y recibirás otro correo con el enlace de descarga. Si ya pagaste, puedes ignorar este correo.',
    button: 'Abrir mi pedido',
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

function paragraph(html, marginTop = 14, align = 'left') {
  return `<p style="margin:${marginTop}px 0 0;color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.75;text-align:${align};">${html}</p>`;
}

// Caixinha arredondada de informações (rótulo + valor), texto à esquerda:
// organizada e fácil de ler no celular, sem nada quadrado.
function infoCard(rows) {
  const linhas = rows.filter(Boolean).map(([rotulo, valor], i) =>
    `<tr><td style="padding:${i ? '14px' : '0'} 0 0;${i ? 'border-top:1.5px dotted #efc3d5;' : ''}color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;text-align:left;"><span style="display:block;color:#b8326b;font-size:11px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;">${escapeHtml(rotulo)}</span><span style="display:block;margin-top:3px;">${valor}</span></td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7fa" style="width:100%;margin:24px 0 0;border-collapse:separate;border:1px solid #f3bfd4;border-radius:26px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><tr><td bgcolor="#fff7fa" style="border-radius:26px;padding:22px 24px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${linhas}</table></td></tr></table>`;
}

// Lista de áudios em caixinha arredondada, um por linha (sem coração: o título já tem).
function itemsCard(label, names) {
  if (!names.length) return '';
  const itens = names.map((name, i) =>
    `<tr><td style="padding:${i ? '12px' : '10px'} 0 0;${i ? 'border-top:1.5px dotted #efc3d5;' : ''}color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;text-align:left;">${escapeHtml(name)}</td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7fa" style="width:100%;margin:24px 0 0;border-collapse:separate;border:1px solid #f3bfd4;border-radius:26px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><tr><td bgcolor="#fff7fa" style="border-radius:26px;padding:20px 24px 22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><p style="margin:0;color:#b8326b;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:.24em;text-align:left;text-transform:uppercase;">${escapeHtml(label)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${itens}</table></td></tr></table>`;
}

// Cartão da mensagem de presente: o destaque carinhoso do e-mail especial.
function messageCard(label, message, from) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff0f6" style="width:100%;margin:28px 0 0;border-collapse:separate;border:1.5px dashed #e58bb1;border-radius:30px;background-color:#fff0f6;background-image:linear-gradient(#fff0f6,#fff0f6);"><tr><td bgcolor="#fff0f6" style="border-radius:30px;padding:28px 30px;background-color:#fff0f6;background-image:linear-gradient(#fff0f6,#fff0f6);text-align:center;"><p style="margin:10px 0 0;color:#b8326b;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:.26em;text-transform:uppercase;">${escapeHtml(label)}</p><p style="margin:18px 0 0;color:#5b2140;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:23px;font-style:italic;line-height:1.6;">“${escapeHtml(message)}”</p><p style="margin:18px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:17px;font-style:italic;">— ${escapeHtml(from)}</p></td></tr></table>`;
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
  byline = 'By Elfka',
  variant = '',
}) {
  const gift = variant === 'gift';
  const safeButtonUrl = escapeHtml(buttonUrl || '');
  const safeLogoUrl = escapeHtml(logoUrl || '');
  const logo = safeLogoUrl
    ? `<img src="${safeLogoUrl}" width="78" height="74" alt="Pretty Poison" style="display:block;width:78px;height:74px;margin:0 auto;border:0;outline:none;text-decoration:none;">`
    : '';
  const button = safeButtonUrl && buttonLabel
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:30px auto 0;border-collapse:separate;"><tr><td align="center" bgcolor="#2f1d27" style="border-radius:999px;background-color:#2f1d27;background-image:linear-gradient(#2f1d27,#2f1d27);"><a href="${safeButtonUrl}" style="display:inline-block;padding:16px 34px;color:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;letter-spacing:.04em;line-height:1.3;text-decoration:none;text-transform:uppercase;">${escapeHtml(buttonLabel)}</a></td></tr></table>`
    : '';
  const divider = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:26px 0 0;border-collapse:collapse;"><tr><td style="border-top:1.5px dotted #e8a7bf;font-size:0;line-height:0;">&nbsp;</td></tr></table>`;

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
      [data-ogsc] .pp-head, [data-ogsb] .pp-head { background-color:#ffe5ec !important; background-image:linear-gradient(#ffe5ec,#ffe5ec) !important; }
      [data-ogsc] .pp-card, [data-ogsb] .pp-card { background-color:#fff9fb !important; background-image:linear-gradient(#fff9fb,#fff9fb) !important; }
      [data-ogsc] .pp-text, [data-ogsb] .pp-text { color:#3d2430 !important; }
    </style>
  </head>
  <body bgcolor="#fff9fb" style="margin:0;padding:0;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);color:#3d2430;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff9fb" style="width:100%;border-collapse:collapse;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);">
      <tr>
        <td align="center" bgcolor="#fff9fb" style="padding:26px 14px;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);color:#3d2430;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff9fb" class="pp-card" style="width:100%;max-width:600px;border-collapse:separate;border:1px solid #f3c6d8;border-radius:36px;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);">
            <tr>
              <td align="center" bgcolor="#ffe5ec" class="pp-head" style="border-radius:36px 36px 0 0;padding:32px 30px 26px;background-color:#ffe5ec;background-image:linear-gradient(#ffe5ec,#ffe5ec);color:#3d2430;">
                ${logo}
                <p style="margin:${logo ? '14px' : '0'} 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:31px;font-weight:600;letter-spacing:.1em;line-height:1.15;text-align:center;">PRETTY POISON</p>
                ${byline ? `<p style="margin:6px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:17px;font-style:italic;line-height:1.4;text-align:center;">${escapeHtml(byline)}</p>` : ''}
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:16px auto 0;border-collapse:separate;"><tr><td align="center" bgcolor="#fff9fb" style="border:1.5px dotted #e8a7bf;border-radius:999px;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);padding:7px 18px;color:#b8326b;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;letter-spacing:.3em;line-height:1.5;">${escapeHtml(tagline)}</td></tr></table>
              </td>
            </tr>
            <tr>
              <td bgcolor="#fff9fb" class="pp-card pp-text" style="border-radius:0 0 36px 36px;padding:30px 34px 36px;background-color:#fff9fb;background-image:linear-gradient(#fff9fb,#fff9fb);color:#3d2430;">
                <h1 style="margin:0;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:28px;font-weight:600;font-style:italic;line-height:1.3;text-align:left;">${escapeHtml(greeting)}</h1>
                <p style="margin:14px 0 0;color:#c9457f;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:${gift ? '23px' : '20px'};font-style:italic;line-height:1.55;text-align:left;">${escapeHtml(lead)}</p>
                ${divider}
                ${bodyHtml}
                ${button}
                ${footerHtml}
                <p style="margin:34px 0 0;padding-top:20px;border-top:1.5px dotted #efc3d5;color:#9b6a7d;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;text-align:center;">${escapeHtml(footerText)}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

// Notinha fiscal térmica no e-mail de compra: mesmo estilo da notinha do
// Admin (papel branco, fitinhas rosa, tracejado, máquina de escrever e
// código de barras decorativo), em tabelas/estilo inline para o Gmail.
function notaEmailHtml({ order, itemNames, t, international }) {
  const n = t.nota;
  const moeda = order?.currency || 'BRL';
  const locale = t.htmlLang === 'pt-BR' ? 'pt-BR' : t.htmlLang;
  const dinheiro = (c) => (Number(c || 0) / 100).toLocaleString(locale, { style: 'currency', currency: moeda });
  const quando = new Date(order?.paidAt || order?.createdAt || Date.now());
  const data = isNaN(quando) ? '—' : quando.toLocaleDateString(locale, { timeZone: 'America/Sao_Paulo' });
  const hora = isNaN(quando) ? '—' : quando.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const manual = Boolean(order?.grantedByAdmin);
  const presente = Boolean(order?.gift && order?.giftFrom);
  const destinataria = order?.giftRecipient || null;
  const nomeNota = order?.customer?.name || '—';
  const emailNota = order?.customer?.email || '—';
  const mensagem = String(order?.giftMessage || '').trim();
  const desconto = Number.isInteger(order?.discountCents) ? order.discountCents : 0;
  const total = Number.isInteger(order?.totalCents) ? order.totalCents : 0;
  const fonte = "font-family:'Courier New',Courier,monospace;color:#3a2a30;";
  const linha = (rotulo, valor, forte = false, tamanho = 13) =>
    `<tr><td style="${fonte}font-size:${tamanho}px;letter-spacing:.5px;text-transform:uppercase;padding:2px 0;text-align:left;">${escapeHtml(rotulo)}</td><td style="${fonte}font-size:${tamanho}px;font-weight:700;padding:2px 0;text-align:right;">${escapeHtml(valor)}</td></tr>`;
  const sep = `<tr><td colspan="2" style="border-top:2px dashed #d9a7bc;padding:0;font-size:0;line-height:0;">&nbsp;</td></tr><tr><td colspan="2" style="padding:5px 0;font-size:0;line-height:0;">&nbsp;</td></tr>`;
  const itens = (itemNames.length ? itemNames : ['—'])
    .map((nome) => `<tr><td colspan="2" style="${fonte}font-size:13px;font-weight:700;padding:2px 0;text-align:left;">${escapeHtml(nome)}</td></tr>`).join('');
  let semente = 0; for (const ch of String(order?.id || 'pretty-poison')) semente += ch.charCodeAt(0);
  let barras = '';
  for (let i = 0; i < 42; i += 1) { semente = (semente * 1103515245 + 12345) % 2147483648; const w = 2 + (semente % 5); barras += `<td width="${w}" bgcolor="${semente % 3 ? '#3a2a30' : '#fffef9'}" style="width:${w}px;height:44px;padding:0;font-size:0;line-height:0;">&nbsp;</td><td width="3" style="width:3px;padding:0;font-size:0;line-height:0;">&nbsp;</td>`; }
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:26px 0 0;border-collapse:collapse;">
    <tr><td bgcolor="#f28bb5" width="64" style="border-radius:0;width:64px;height:14px;padding:0;font-size:0;line-height:0;opacity:.55;">&nbsp;</td><td style="padding:0;font-size:0;line-height:0;">&nbsp;</td><td bgcolor="#f28bb5" width="64" style="border-radius:0;width:64px;height:14px;padding:0;font-size:0;line-height:0;opacity:.55;">&nbsp;</td></tr>
    <tr><td colspan="3" bgcolor="#fffef9" style="border-radius:28px;background-color:#fffef9;background-image:linear-gradient(#fffef9,#fffef9);padding:24px 24px 28px;">
      <p style="margin:0;${fonte}font-size:21px;font-weight:700;letter-spacing:3px;text-align:center;">PRETTY POISON</p>
      <p style="margin:2px 0 0;${fonte}font-size:11px;letter-spacing:2px;text-transform:uppercase;text-align:center;color:#8a6a76;">By Elfka</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:14px;">
        ${sep}
        <tr><td colspan="2" style="${fonte}font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;text-align:center;padding:2px 0;">${escapeHtml(n.titulo)}</td></tr>
        ${sep}
        ${linha(n.cliente, nomeNota)}
        ${linha(n.email, emailNota)}
        ${linha(n.data, data)}
        ${linha(n.horario, hora)}
        ${sep}
        <tr><td colspan="2" style="${fonte}font-size:12px;letter-spacing:.5px;text-transform:uppercase;padding:2px 0;text-align:left;">${escapeHtml(n.produto)}</td></tr>
        ${itens}
        ${sep}
        ${linha(n.subtotal, dinheiro(total + desconto))}
        ${linha(n.cupom, order?.couponCode || n.naoUsou)}
        ${linha(n.desconto, desconto ? `−${dinheiro(desconto)}` : dinheiro(0))}
        ${linha(n.total, dinheiro(total), true, 16)}
        ${sep}
        ${destinataria ? linha(n.presentePara, `${destinataria.name} (${destinataria.email})`) : presente ? linha(n.presenteadoPor, order.giftFrom) : ''}
        ${mensagem ? `<tr><td colspan="2" style="${fonte}font-size:13px;padding:4px 0;text-align:left;">“${escapeHtml(mensagem)}”</td></tr>` : ''}
        ${linha(n.pagamento, presente && manual ? n.presente : manual ? n.adicionado : international ? n.cartao : 'Pix')}
        ${linha(n.status, manual ? n.liberado : n.pago)}
        ${sep}
      </table>
      <p style="margin:0;${fonte}font-size:12px;letter-spacing:1px;text-transform:uppercase;text-align:center;">${escapeHtml(manual ? n.aproveite : n.obrigada)}</p>
      <p style="margin:4px 0 0;${fonte}font-size:12px;text-align:center;color:#c9457f;">${escapeHtml(n.frase)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:16px auto 4px;border-collapse:collapse;"><tr>${barras}</tr></table>
      <p style="margin:0;${fonte}font-size:11px;letter-spacing:2px;text-align:center;color:#8a6a76;">PRETTYPOISON.VERCEL.APP</p>
    </td></tr>
  </table>`;
  const texto = [
    '', 'PRETTY POISON', 'By Elfka', '- - - - - - - - - - - - - - -',
    n.titulo.toUpperCase(), '- - - - - - - - - - - - - - -',
    `${n.cliente}: ${nomeNota}`,
    `${n.email}: ${emailNota}`,
    `${n.data}: ${data}`, `${n.horario}: ${hora}`,
    '- - - - - - - - - - - - - - -', `${n.produto}:`,
    ...(itemNames.length ? itemNames : ['—']),
    '- - - - - - - - - - - - - - -',
    `${n.subtotal}: ${dinheiro(total + desconto)}`,
    `${n.cupom}: ${order?.couponCode || n.naoUsou}`,
    `${n.desconto}: ${desconto ? `−${dinheiro(desconto)}` : dinheiro(0)}`,
    `${n.total}: ${dinheiro(total)}`,
    '- - - - - - - - - - - - - - -',
    ...(destinataria ? [`${n.presentePara}: ${destinataria.name} (${destinataria.email})`] : presente ? [`${n.presenteadoPor}: ${order.giftFrom}`] : []),
    ...(mensagem ? [`“${mensagem}”`] : []),
    `${n.pagamento}: ${presente && manual ? n.presente : manual ? n.adicionado : international ? n.cartao : 'Pix'}`,
    `${n.status}: ${manual ? n.liberado : n.pago}`,
    '- - - - - - - - - - - - - - -',
    manual ? n.aproveite : n.obrigada, n.frase, 'PRETTYPOISON.VERCEL.APP',
  ].join('\n');
  return { html, texto };
}

export function createEmailAdapter(env = process.env, fetchFn = fetch) {
  const apiKey = String(env.BREVO_API_KEY || '').trim();
  const from = cleanEmail(env.EMAIL_FROM);
  const fromName = String(env.EMAIL_FROM_NAME || 'Pretty Poison').trim() || 'Pretty Poison';
  const logoUrl = logoUrlFor(env.PUBLIC_BASE_URL);
  // Avisos internos para a dona da loja (cadastro novo e compra paga).
  const ownerEmail = cleanEmail(env.OWNER_NOTIFY_EMAIL || 'prettypoisoncontact@gmail.com');
  const enabled = Boolean(apiKey && isEmail(from));

  async function send({ toEmail, toName, subject, htmlContent, textContent, tags, attachment }) {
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
          ...(attachment?.length ? { attachment } : {}),
        }),
      });
    } catch {
      return { sent: false, reason: 'email_provider_unavailable' };
    }
    if (!response.ok) {
      // Guarda só um código curto do provedor para diagnóstico. Nunca registra
      // destinatário, código Pix, chave ou o corpo inteiro do erro.
      let providerCode = '';
      try {
        const data = await response.json();
        providerCode = String(data?.code || data?.error || '')
          .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
      } catch {}
      return {
        sent: false, reason: 'email_provider_error', status: response.status,
        ...(providerCode ? { providerCode } : {}),
      };
    }
    return { sent: true, status: response.status };
  }

  return {
    enabled,

    async sendAccountConfirmation({ account, confirmationUrl }) {
      const language = ORDER_EMAIL_TEXT[account?.language] ? account.language : 'pt';
      const t = ACCOUNT_EMAIL_TEXT[language];
      const shell = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(account?.name, language);
      return send({
        toEmail: account?.email,
        toName: account?.name,
        subject: t.confirmSubject,
        tags: ['pretty-poison', 'account-confirmation'],
        htmlContent: prettyEmail({
          preheader: t.confirmPreheader,
          greeting,
          lead: t.confirmLead,
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph(t.confirmBody1, 22),
            paragraph(t.confirmBody2),
            paragraph(t.confirmBody3),
          ].join(''),
          buttonLabel: t.confirmButton,
          buttonUrl: confirmationUrl,
          footerHtml: paragraph(t.confirmFooter, 24, 'center'),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${shell.tagline} —\n\n${greeting}\n\n${t.confirmLead}\n\n${t.confirmText1}\n\n${t.confirmBody3.replace(/<[^>]+>/g, '')}\n\n${t.confirmButton}: ${confirmationUrl}\n\n${t.confirmFooter}\n\n${shell.footer}`,
      });
    },

    async sendPasswordReset({ account, resetUrl }) {
      const language = ORDER_EMAIL_TEXT[account?.language] ? account.language : 'pt';
      const t = ACCOUNT_EMAIL_TEXT[language];
      const shell = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(account?.name, language);
      return send({
        toEmail: account?.email,
        toName: account?.name,
        subject: t.resetSubject,
        tags: ['pretty-poison', 'password-reset'],
        htmlContent: prettyEmail({
          preheader: t.resetPreheader,
          greeting,
          lead: t.resetLead,
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph(t.resetBody1, 22),
            paragraph(t.resetBody2),
          ].join(''),
          buttonLabel: t.resetButton,
          buttonUrl: resetUrl,
          footerHtml: paragraph(t.resetFooter, 24, 'center'),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${shell.tagline} —\n\n${greeting}\n\n${t.resetLead}\n\n${t.resetText1}\n\n${t.resetButton}: ${resetUrl}\n\n${t.resetFooter}\n\n${shell.footer}`,
      });
    },

    async sendWelcome({ account, collectionUrl }) {
      const language = ORDER_EMAIL_TEXT[account?.language] ? account.language : 'pt';
      const t = ACCOUNT_EMAIL_TEXT[language];
      const shell = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(account?.name, language);
      return send({
        toEmail: account?.email,
        toName: account?.name,
        subject: t.welcomeSubject,
        tags: ['pretty-poison', 'account-welcome'],
        htmlContent: prettyEmail({
          preheader: t.welcomePreheader,
          greeting,
          lead: t.welcomeLead,
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph(t.welcomeBody1, 22),
            paragraph(t.welcomeBody2),
            paragraph(t.welcomeBody3),
          ].join(''),
          buttonLabel: t.welcomeButton,
          buttonUrl: collectionUrl,
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${shell.tagline} —\n\n${greeting}\n\n${t.welcomeLead}\n\n${t.welcomeText1}\n\n${t.welcomeButton}: ${collectionUrl}\n\n${t.welcomeBody3}\n\n${shell.footer}`,
      });
    },

    // Anúncio de áudio novo para quem pediu novidades (e teste só para a
    // dona, com o mesmo visual que a cliente recebe).
    async sendNewAudioAnnouncement({ toEmail, toName, product, storeUrl, coverUrl, test = false }) {
      const shell = ORDER_EMAIL_TEXT.pt;
      const name = String(product?.name || 'Áudio novo').trim();
      const shortName = name.replace(/^[^A-Za-zÀ-ÿ]+/, '').split(':')[0].trim() || name;
      // Elegante, com curiosidade e sem preço: ela confere na loja.
      // Título completo do áudio no corpo, capa aparecendo.
      const greeting = greetingFor(test ? 'Pretty' : toName, 'pt');
      const cover = coverUrl
        ? `<p style="margin:26px 0 0;text-align:center;"><a href="${escapeHtml(storeUrl)}" style="text-decoration:none;"><img src="${escapeHtml(coverUrl)}" alt="Capa de ${escapeHtml(shortName)}" width="480" style="display:block;width:100%;max-width:480px;height:auto;margin:0 auto;border:0;border-radius:28px;"></a></p>`
        : '';
      const title = `<p style="margin:24px 0 0;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:21px;font-weight:600;line-height:1.45;text-align:center;">${escapeHtml(name)}</p>`;
      return send({
        toEmail,
        toName,
        subject: `${test ? '[Teste] ' : ''}♡ Novo áudio na Pretty Poison: ${shortName}`,
        tags: ['pretty-poison', test ? 'new-audio-test' : 'new-audio-announcement'],
        htmlContent: prettyEmail({
          preheader: `${shortName} acabou de chegar à Pretty Poison. Venha conhecer.`,
          greeting,
          lead: 'Alguns desejos a gente guarda. Outros, a gente escuta.',
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph('Tem <strong>áudio novo</strong> na loja, preparado com carinho para os desejos que só você conhece.', 22),
            cover,
            title,
            paragraph('Entre para conhecer os detalhes, os benefícios e sentir se ele foi feito para você.', 18),
          ].join(''),
          buttonLabel: 'Ver na loja',
          buttonUrl: storeUrl,
          footerHtml: paragraph(test
            ? 'Este é o teste só para você, Pretty: nenhuma cliente recebeu este e-mail.'
            : 'Você recebe este e-mail porque pediu novidades na loja Pretty Poison. Se não quiser mais, é só responder pedindo para sair.', 24, 'center'),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${shell.tagline} —\n\n${greeting}\n\nAlguns desejos a gente guarda. Outros, a gente escuta. ♡\n\nTem áudio novo na loja, preparado com carinho para os desejos que só você conhece.\n\n${name}\n\nEntre para conhecer os detalhes, os benefícios e sentir se ele foi feito para você.\n\nVer na loja: ${storeUrl}\n\n${shell.footer}`,
      });
    },

    // Anúncio de cupom de desconto para quem pediu novidades (e teste só
    // para a dona), no mesmo padrão elegante do anúncio de áudio.
    async sendCouponAnnouncement({ toEmail, toName, coupon, storeUrl, test = false }) {
      const shell = ORDER_EMAIL_TEXT.pt;
      const code = String(coupon?.code || '').trim().toUpperCase();
      const discount = coupon?.type === 'percent'
        ? `${coupon.value}% de desconto`
        : `${(Number(coupon?.value || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de desconto`;
      const expiry = coupon?.expiresAt
        ? `Vale até ${new Date(coupon.expiresAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`
        : '';
      const greeting = greetingFor(test ? 'Pretty' : toName, 'pt');
      const codeBox = `<p style="margin:26px auto 0;max-width:360px;padding:18px 20px;background:#fff9fb;border:1.5px dashed #e8a7bf;border-radius:26px;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:26px;font-weight:700;letter-spacing:3px;text-align:center;">${escapeHtml(code)}</p>`;
      return send({
        toEmail,
        toName,
        subject: `${test ? '[Teste] ' : ''}♡ Cupom de desconto na Pretty Poison`,
        tags: ['pretty-poison', test ? 'coupon-test' : 'coupon-announcement'],
        htmlContent: prettyEmail({
          preheader: `Um cupom de ${discount} esperando por você na Pretty Poison.`,
          greeting,
          lead: 'Um cupom para você.',
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph(`Preparei um <strong>cupom de ${escapeHtml(discount)}</strong> para os desejos que só você conhece. Use o código abaixo na hora de comprar na loja:`, 22),
            codeBox,
            paragraph(`Entre, escolha seu áudio e use o cupom na sacola.${expiry ? ` ${expiry}` : ''}`, 18),
          ].join(''),
          buttonLabel: 'Ver na loja',
          buttonUrl: storeUrl,
          footerHtml: paragraph(test
            ? 'Este é o teste só para você, Pretty: nenhuma cliente recebeu este e-mail.'
            : 'Você recebe este e-mail porque pediu novidades na loja Pretty Poison. Se não quiser mais, é só responder pedindo para sair.', 24, 'center'),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${shell.tagline} —\n\n${greeting}\n\nUm cupom para você. ♡\n\nPreparei um cupom de ${discount} para os desejos que só você conhece. Use o código abaixo na hora de comprar na loja:\n\n${code}\n\nEntre, escolha seu áudio e use o cupom na sacola.${expiry ? ` ${expiry}` : ''}\n\nVer na loja: ${storeUrl}\n\n${shell.footer}`,
      });
    },

    async sendOwnerAdminPasswordReset({ resetUrl }) {
      const shell = ORDER_EMAIL_TEXT.pt;
      return send({
        toEmail: ownerEmail,
        subject: 'Pretty Poison: trocar a senha do Admin',
        tags: ['pretty-poison', 'owner-admin-password-reset'],
        htmlContent: prettyEmail({
          preheader: 'Link para criar uma senha nova do Admin.',
          greeting: 'Olá, Pretty!',
          lead: 'Você pediu para trocar a senha do Admin. 💗',
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph('Toque no botão abaixo para criar sua <strong>senha nova do Admin</strong>. O link vale por <strong>30 minutos</strong> e só pode ser usado <strong>uma vez</strong>.', 22),
          ].join(''),
          buttonLabel: 'Criar senha nova',
          buttonUrl: resetUrl,
          footerHtml: paragraph('Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.', 24, 'center'),
        }),
        textContent: `PRETTY POISON\n\nOlá, Pretty!\n\nVocê pediu para trocar a senha do Admin. Use o link abaixo em até 30 minutos (uso único):\n${resetUrl}\n\nSe não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`,
      });
    },

    async sendOwnerNewAccount({ account }) {
      const name = String(account?.name || '').trim();
      const email = cleanEmail(account?.email);
      const shell = ORDER_EMAIL_TEXT.pt;
      return send({
        toEmail: ownerEmail,
        subject: 'Pretty Poison: nova conta criada na loja',
        tags: ['pretty-poison', 'owner-new-account'],
        htmlContent: prettyEmail({
          preheader: 'Uma nova conta foi criada na sua loja.',
          greeting: 'Olá, Pretty!',
          lead: 'Uma nova conta foi criada na sua loja. 💗',
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            paragraph(`<strong>Nome:</strong> ${escapeHtml(name || '—')}`, 22),
            paragraph(`<strong>E-mail:</strong> ${escapeHtml(email || '—')}`),
          ].join(''),
        }),
        textContent: `PRETTY POISON\n\nOlá, Pretty!\n\nUma nova conta foi criada na sua loja.\n\nNome: ${name || '—'}\nE-mail: ${email || '—'}`,
      });
    },

    async sendOwnerOrderPaid({ order }) {
      const name = String(order?.customer?.name || '').trim();
      const email = cleanEmail(order?.customer?.email);
      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const total = Number.isInteger(order?.totalCents)
        ? (order.totalCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
        : '—';
      const provider = order?.payment?.provider === 'stripe' || order?.paymentMethod === 'stripe'
        ? 'cartão (Stripe)' : 'Pix';
      const giftRecipient = order?.giftRecipient?.email ? order.giftRecipient : null;
      const giftMessage = String(order?.giftMessage || '').trim();
      const shell = ORDER_EMAIL_TEXT.pt;
      // Aviso da dona leva a notinha fiscal completa (a mesma de quem
      // comprou): cliente, data, horário, produtos, subtotal, cupom,
      // desconto, total, pagamento e status — sem sentir falta de nada.
      const nota = notaEmailHtml({
        order, itemNames, t: shell,
        international: provider.startsWith('cartão'),
      });
      return send({
        toEmail: ownerEmail,
        subject: giftRecipient ? `Pretty Poison: presente enviado — compra paga de ${total}` : `Pretty Poison: compra de pronta entrega paga — ${total}`,
        tags: ['pretty-poison', 'owner-order-paid'],
        htmlContent: prettyEmail({
          preheader: giftRecipient ? 'Uma compra-presente foi paga e o presente foi enviado.' : 'Uma compra de pronta entrega foi paga e liberada na sua loja.',
          greeting: 'Olá, Pretty!',
          lead: giftRecipient ? 'Uma compra-presente foi paga e o presente foi enviado.' : 'Uma compra de pronta entrega foi paga e liberada na sua loja.',
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: shell.footer,
          bodyHtml: [
            infoCard([
              ['Cliente', escapeHtml(name || '—')],
              ['E-mail', escapeHtml(email || '—')],
              ['Produto(s)', escapeHtml(itemNames.join(', ') || '—')],
              ['Valor', `${escapeHtml(total)} via ${escapeHtml(provider)}`],
              ...(giftRecipient ? [['Enviou como presente para', `${escapeHtml(giftRecipient.name || '—')} (${escapeHtml(giftRecipient.email)})`]] : []),
            ]),
            ...(giftRecipient && giftMessage ? [messageCard('Mensagem de presente', giftMessage, name || '—')] : []),
            paragraph('A notinha completa dessa compra está aqui embaixo, para você guardar.', 22),
            nota.html,
            ...(giftRecipient ? [paragraph('A notinha com valores vai só para quem comprou (e para você); a pessoa presenteada recebe o e-mail de presente, sem valores.', 22)] : []),
          ].join(''),
        }),
        textContent: `PRETTY POISON\n\nOlá, Pretty!\n\n${giftRecipient ? 'Uma compra-presente foi paga e o presente foi enviado.' : 'Uma compra de pronta entrega foi paga e liberada na sua loja.'}\n\nCliente: ${name || '—'}\nE-mail: ${email || '—'}\nProduto(s): ${itemNames.join(', ') || '—'}\nValor: ${total} via ${provider}${giftRecipient ? `\nEnviou como presente para: ${giftRecipient.name || '—'} (${giftRecipient.email})${giftMessage ? `\nMensagem de presente: “${giftMessage}”` : ''}` : ''}\n${nota.texto}${giftRecipient ? '\n\nA notinha com valores vai só para quem comprou (e para você); a pessoa presenteada recebe o e-mail de presente, sem valores.' : ''}`,
      });
    },


    async sendPixCreated({ order, checkoutUrl }) {
      const pixCode = String(order?.payment?.qrCode || '').trim();
      if (!pixCode) return { sent: false, reason: 'pix_code_missing' };
      const customerName = String(order?.customer?.name || '').trim();
      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const language = PIX_EMAIL_TEXT[order?.language] ? order.language : 'pt';
      const t = PIX_EMAIL_TEXT[language];
      const shell = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(customerName, language);
      const plural = itemNames.length > 1;
      const total = Number.isInteger(order?.totalCents)
        ? (order.totalCents / 100).toLocaleString(t.locale, { style: 'currency', currency: 'BRL' })
        : '—';
      const expiresMs = Date.parse(order?.payment?.expiresAt || '');
      const expiresWhen = Number.isFinite(expiresMs)
        ? new Intl.DateTimeFormat(t.locale, {
          dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
        }).format(new Date(expiresMs))
        : '';
      const itemsHtml = itemsCard(plural ? t.itemsPlural : t.itemsSingular, itemNames);
      const stepsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7fa" style="width:100%;margin:24px 0 0;border-collapse:separate;border:1px solid #f3bfd4;border-radius:26px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><tr><td bgcolor="#fff7fa" style="border-radius:26px;padding:14px 22px;background-color:#fff7fa;background-image:linear-gradient(#fff7fa,#fff7fa);"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${t.steps
        .map((step, index) => `<tr><td width="38" valign="top" style="padding:7px 10px 7px 0;"><span style="display:inline-block;width:28px;height:28px;border-radius:999px;background-color:#b8326b;background-image:linear-gradient(#b8326b,#b8326b);color:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;line-height:28px;text-align:center;">${index + 1}</span></td><td valign="top" style="padding:9px 0;color:#5b3142;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;text-align:left;">${escapeHtml(step)}</td></tr>`)
        .join('')}</table></td></tr></table>`;
      // O qr_code_base64 do Mercado Pago é tratado na tela como PNG. Não o
      // reutilize aqui com nome .gif: o Brevo identifica o anexo pela
      // extensão e pode recusar o e-mail inteiro. Gere o QR da loja a partir
      // do copia e cola, em GIF de verdade, para extensão e conteúdo baterem.
      let qrBase64 = '';
      try { qrBase64 = qrPngBase64(pixCode); } catch { qrBase64 = ''; }
      const qrHtml = qrBase64
        ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:22px auto 0;border-collapse:separate;"><tr><td align="center" bgcolor="#ffffff" style="border-radius:28px;border:1px solid #f3bfd4;background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);padding:18px;"><img src="cid:qr-pix.gif" alt="QR Code Pix" width="220" height="220" style="display:block;width:220px;height:220px;border:0;border-radius:20px;"></td></tr></table>`
        : '';
      const codeHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;margin:18px 0 0;border-collapse:separate;border:1px solid #f3bfd4;border-radius:22px;background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);"><tr><td bgcolor="#ffffff" style="border-radius:22px;padding:16px 18px;background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);color:#3d2430;font-family:'Courier New',Courier,monospace;font-size:13px;line-height:1.6;text-align:left;word-break:break-all;">${escapeHtml(pixCode)}</td></tr></table>`;
      const itemsText = itemNames.length
        ? `\n\n${plural ? t.itemsPlural : t.itemsSingular}:\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';

      const payload = (withQr) => ({
        toEmail: order?.customer?.email,
        toName: customerName,
        subject: t.subject(total),
        tags: ['pretty-poison', 'pix-created'],
        ...(withQr && qrBase64 ? { attachment: [{ content: qrBase64, name: 'qr-pix.gif' }] } : {}),
        htmlContent: prettyEmail({
          preheader: t.preheader,
          greeting,
          lead: t.lead,
          logoUrl,
          htmlLang: shell.htmlLang,
          tagline: shell.tagline,
          footerText: 'Pretty Poison ♡',
          byline: '',
          bodyHtml: [
            paragraph(t.intro, 22),
            paragraph(`<strong style="color:#b8326b;font-size:22px;">${escapeHtml(t.payLabel)} ${escapeHtml(total)}</strong>`, 20, 'center'),
            itemsHtml,
            stepsHtml,
            ...(withQr ? [qrHtml] : []),
            paragraph(`<strong>${escapeHtml(t.codeLabel)}</strong>`, 22, 'center'),
            codeHtml,
            ...(expiresWhen ? [paragraph(t.expires(escapeHtml(expiresWhen)))] : []),
            paragraph(t.after),
          ].join(''),
          buttonLabel: checkoutUrl ? t.button : '',
          buttonUrl: checkoutUrl || '',
        }),
        textContent: `PRETTY POISON\n— ${shell.tagline} —\n\n${greeting}\n\n${t.lead}\n\n${t.introText}\n\n${t.payLabel} ${total}${itemsText}\n\n${t.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}\n\n${t.codeLabel}:\n${pixCode}${expiresWhen ? `\n\n${t.expiresText(expiresWhen)}` : ''}\n\n${t.after}${checkoutUrl ? `\n\n${t.button}: ${checkoutUrl}` : ''}\n\nPretty Poison`,
      });
      const result = await send(payload(true));
      // Se o provedor recusar a requisição com anexo (4xx), tente uma única
      // vez sem a imagem. A cliente ainda recebe o copia e cola e o botão do
      // pedido, onde o QR continua visível. Não repete em 5xx/indisponível,
      // quando o primeiro envio pode ter sido aceito.
      if (!result.sent && qrBase64 && [400, 413, 415, 422].includes(result.status)) {
        return send(payload(false));
      }
      return result;
    },


    // Cliente recebe e-mail quando a dona adiciona um áudio na coleção dela.
    // Se for presente de outra pessoa, o nome de quem presenteou vai no
    // assunto/corpo e na notinha.
    async sendAudioGranted({ order, collectionUrl, coverUrl }) {
      const customerName = String(order?.customer?.name || '').trim();
      const itemNames = Array.isArray(order?.items)
        ? order.items.map((item) => String(item?.name || '').trim()).filter(Boolean)
        : [];
      const language = ORDER_EMAIL_TEXT[order?.language] ? order.language : 'pt';
      const t = ORDER_EMAIL_TEXT[language];
      const greeting = greetingFor(customerName, language);
      const presente = Boolean(order?.gift && order?.giftFrom);
      const giftFrom = String(order?.giftFrom || '').trim();
      const textos = {
        pt: {
          subject: presente ? `♡ Você recebeu um presente de ${giftFrom} na Pretty Poison` : '♡ Novo áudio na sua coleção Pretty Poison',
          lead: presente ? 'Você recebeu um presente.' : 'Um áudio novo chegou na sua coleção.',
          body: presente
            ? `<strong>${escapeHtml(giftFrom)}</strong> te enviou um presente: um áudio da <strong>Pretty Poison</strong>, feito para os desejos que só você conhece. Ele já está na sua coleção, prontinho para baixar e escutar quando quiser.`
            : 'Adicionei um áudio na sua coleção da <strong>Pretty Poison</strong>. Ele já está liberado, prontinho para baixar e escutar quando quiser.',
          bodyText: presente
            ? `${giftFrom} te enviou um presente: um áudio da Pretty Poison, feito para os desejos que só você conhece. Ele já está na sua coleção, prontinho para baixar e escutar quando quiser.`
            : 'Adicionei um áudio na sua coleção da Pretty Poison. Ele já está liberado, prontinho para baixar e escutar quando quiser.',
          button: 'Abrir minha coleção',
          keep: 'Guarde este e-mail com carinho. O áudio fica guardado na sua coleção, entrando com o mesmo e-mail.',
        },
        en: {
          subject: presente ? `♡ You received a gift from ${giftFrom} at Pretty Poison` : '♡ New audio in your Pretty Poison collection',
          lead: presente ? 'You received a gift.' : 'A new audio arrived in your collection.',
          body: presente
            ? `<strong>${escapeHtml(giftFrom)}</strong> sent you a gift: an audio from <strong>Pretty Poison</strong>. It is already in your collection, ready to download and listen whenever you like.`
            : 'I added an audio to your <strong>Pretty Poison</strong> collection. It is ready to download and listen whenever you like.',
          bodyText: presente
            ? `${giftFrom} sent you a gift: an audio from Pretty Poison. It is already in your collection, ready to download and listen whenever you like.`
            : 'I added an audio to your Pretty Poison collection. It is ready to download and listen whenever you like.',
          button: 'Open my collection',
          keep: 'Keep this email with love. The audio stays in your collection, signing in with the same email.',
        },
        es: {
          subject: presente ? `♡ Recibiste un regalo de ${giftFrom} en Pretty Poison` : '♡ Nuevo audio en tu colección de Pretty Poison',
          lead: presente ? 'Recibiste un regalo.' : 'Un audio nuevo llegó a tu colección.',
          body: presente
            ? `<strong>${escapeHtml(giftFrom)}</strong> te envió un regalo: un audio de <strong>Pretty Poison</strong>. Ya está en tu colección, listo para descargar y escuchar cuando quieras.`
            : 'Añadí un audio a tu colección de <strong>Pretty Poison</strong>. Ya está listo para descargar y escuchar cuando quieras.',
          bodyText: presente
            ? `${giftFrom} te envió un regalo: un audio de Pretty Poison. Ya está en tu colección, listo para descargar y escuchar cuando quieras.`
            : 'Añadí un audio a tu colección de Pretty Poison. Ya está listo para descargar y escuchar cuando quieras.',
          button: 'Abrir mi colección',
          keep: 'Guarda este correo con cariño. El audio queda en tu colección, entrando con el mismo correo.',
        },
      }[language];
      const cover = coverUrl
        ? `<p style="margin:26px 0 0;text-align:center;"><a href="${escapeHtml(collectionUrl || '')}" style="text-decoration:none;"><img src="${escapeHtml(coverUrl)}" alt="" width="480" style="display:block;width:100%;max-width:480px;height:auto;margin:0 auto;border:0;border-radius:28px;"></a></p>`
        : '';
      const title = itemNames.length
        ? `<p style="margin:24px 0 0;color:#3d2430;font-family:Georgia,'Playfair Display','Times New Roman',serif;font-size:21px;font-weight:600;line-height:1.45;text-align:center;">${itemNames.map(escapeHtml).join('<br>')}</p>`
        : '';
      // Notinha fiscal e so de quem comprou: presenteada nao recebe.
      const nota = presente ? { html: '', texto: '' } : notaEmailHtml({ order, itemNames, t, international: false });
      const giftMessage = String(order?.giftMessage || '').trim();
      const mensagemHtml = presente && giftMessage
        ? messageCard({ pt: 'Uma mensagem para você', en: 'A message for you', es: 'Un mensaje para ti' }[language], giftMessage, giftFrom)
        : '';
      return send({
        toEmail: order?.customer?.email,
        toName: customerName,
        subject: textos.subject,
        tags: ['pretty-poison', presente ? 'audio-gift' : 'audio-granted'],
        htmlContent: prettyEmail({
          preheader: textos.lead,
          greeting,
          lead: textos.lead,
          logoUrl,
          htmlLang: t.htmlLang,
          tagline: t.tagline,
          footerText: t.footer,
          variant: presente ? 'gift' : '',
          bodyHtml: [paragraph(textos.body, 22), mensagemHtml, cover, title, nota.html].join(''),
          buttonLabel: textos.button,
          buttonUrl: collectionUrl,
          footerHtml: paragraph(textos.keep, 24, 'center'),
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${t.tagline} —\n\n${greeting}\n\n${textos.lead}\n\n${textos.bodyText}\n\n${itemNames.join('\n')}\n${nota.texto}\n\n${textos.button}: ${collectionUrl}\n\n${textos.keep}\n\n${t.footer}`,
      });
    },

    async sendOrderPaid({ order, downloadUrl, collectionUrl, coverUrl, audience = 'buyer' }) {
      const giftRecipient = order?.giftRecipient || null;
      const isGift = Boolean(giftRecipient?.email && order?.giftFrom);
      const toRecipient = isGift && audience === 'recipient';
      const customerName = String((toRecipient ? giftRecipient.name : order?.customer?.name) || '').trim();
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
      const giftFrom = String(order?.giftFrom || '').trim();
      const giftMessage = String(order?.giftMessage || '').trim();
      const giftTexts = {
        pt: { subject: `♡ Você recebeu um presente de ${giftFrom} na Pretty Poison`, lead: 'Você recebeu um presente.',
          body: `<strong>${escapeHtml(giftFrom)}</strong> te enviou um presente: ${plural ? 'áudios' : 'um áudio'} da <strong>Pretty Poison</strong>, feito para os desejos que só você conhece. Já está liberado para baixar e fica guardado na sua coleção, entrando com este e-mail.`,
          bodyText: `${giftFrom} te enviou um presente: ${plural ? 'áudios' : 'um áudio'} da Pretty Poison, feito para os desejos que só você conhece. Já está liberado para baixar e fica guardado na sua coleção, entrando com este e-mail.`,
          messageLabel: 'Uma mensagem para você',
          buyerSubject: '♡ Presente enviado — Pretty Poison', buyerLead: 'Seu presente foi enviado.', buyerItemsSingular: 'Áudio do presente', buyerItemsPlural: 'Áudios do presente', collectionButton: 'Abrir minha coleção',
          buyerBody: `Pagamento confirmado! Enviamos o presente para <strong>${escapeHtml(giftRecipient?.name || '')}</strong> (${escapeHtml(giftRecipient?.email || '')})${giftMessage ? ', com a sua mensagem em destaque' : ''}. A sua notinha está aqui embaixo, só para você.`,
          buyerBodyText: `Pagamento confirmado! Enviamos o presente para ${giftRecipient?.name || ''} (${giftRecipient?.email || ''})${giftMessage ? ', com a sua mensagem em destaque' : ''}. A sua notinha está aqui embaixo, só para você.` },
        en: { subject: `♡ You received a gift from ${giftFrom} at Pretty Poison`, lead: 'You received a gift.',
          body: `<strong>${escapeHtml(giftFrom)}</strong> sent you a gift: ${plural ? 'audios' : 'an audio'} from <strong>Pretty Poison</strong>, made for the wishes only you know. It is ready to download and stays in your collection, signing in with this email.`,
          bodyText: `${giftFrom} sent you a gift: ${plural ? 'audios' : 'an audio'} from Pretty Poison, made for the wishes only you know. It is ready to download and stays in your collection, signing in with this email.`,
          messageLabel: 'A message for you',
          buyerSubject: '♡ Gift sent — Pretty Poison', buyerLead: 'Your gift was sent.', buyerItemsSingular: 'Gift audio', buyerItemsPlural: 'Gift audios', collectionButton: 'Open my collection',
          buyerBody: `Payment confirmed! We sent the gift to <strong>${escapeHtml(giftRecipient?.name || '')}</strong> (${escapeHtml(giftRecipient?.email || '')})${giftMessage ? ', with your message highlighted' : ''}. Your receipt is below, just for you.`,
          buyerBodyText: `Payment confirmed! We sent the gift to ${giftRecipient?.name || ''} (${giftRecipient?.email || ''})${giftMessage ? ', with your message highlighted' : ''}. Your receipt is below, just for you.` },
        es: { subject: `♡ Recibiste un regalo de ${giftFrom} en Pretty Poison`, lead: 'Recibiste un regalo.',
          body: `<strong>${escapeHtml(giftFrom)}</strong> te envió un regalo: ${plural ? 'audios' : 'un audio'} de <strong>Pretty Poison</strong>, hecho para los deseos que solo tú conoces. Ya está listo para descargar y queda guardado en tu colección, entrando con este correo.`,
          bodyText: `${giftFrom} te envió un regalo: ${plural ? 'audios' : 'un audio'} de Pretty Poison, hecho para los deseos que solo tú conoces. Ya está listo para descargar y queda guardado en tu colección, entrando con este correo.`,
          messageLabel: 'Un mensaje para ti',
          buyerSubject: '♡ Regalo enviado — Pretty Poison', buyerLead: 'Tu regalo fue enviado.', buyerItemsSingular: 'Audio del regalo', buyerItemsPlural: 'Audios del regalo', collectionButton: 'Abrir mi colección',
          buyerBody: `¡Pago confirmado! Enviamos el regalo a <strong>${escapeHtml(giftRecipient?.name || '')}</strong> (${escapeHtml(giftRecipient?.email || '')})${giftMessage ? ', con tu mensaje destacado' : ''}. Tu notita está aquí abajo, solo para ti.`,
          buyerBodyText: `¡Pago confirmado! Enviamos el regalo a ${giftRecipient?.name || ''} (${giftRecipient?.email || ''})${giftMessage ? ', con tu mensaje destacado' : ''}. Tu notita está aquí abajo, solo para ti.` },
      }[language];
      const confirmedText = toRecipient ? giftTexts.lead : isGift ? giftTexts.buyerLead : international ? t.leadCard : t.leadPix;
      const subject = toRecipient ? giftTexts.subject : isGift ? giftTexts.buyerSubject : plural ? t.subjectPlural : t.subjectSingular;
      // Quem envia o presente nao recebe audio liberado: so quem recebe.
      const itemsTitle = isGift && !toRecipient
        ? (plural ? giftTexts.buyerItemsPlural : giftTexts.buyerItemsSingular)
        : (plural ? t.itemsPlural : t.itemsSingular);
      const itemsHtml = itemsCard(itemsTitle, itemNames);
      const itemsText = itemNames.length
        ? `\n\n${itemsTitle}:\n${itemNames.map((name) => `- ${name}`).join('\n')}`
        : '';
      const safeCollectionUrl = escapeHtml(collectionUrl || '');
      const collectionHtml = isGift ? paragraph(t.keepEmail, 24, 'center') : safeCollectionUrl
        ? paragraph(t.collectionHtml(safeCollectionUrl), 24, 'center')
        : paragraph(t.keepEmail, 24, 'center');
      const collectionText = collectionUrl ? t.collectionText(collectionUrl) : '';
      const buttonLabel = plural ? t.buttonPlural : t.buttonSingular;
      // Notinha fiscal e so de quem comprou: presenteada nao recebe (nem valores).
      const nota = toRecipient ? { html: '', texto: '' } : notaEmailHtml({ order, itemNames, t, international });
      const mensagemDestaque = toRecipient && giftMessage ? messageCard(giftTexts.messageLabel, giftMessage, giftFrom) : '';
      // Quem recebe presente ve capa, nome do audio e botao da colecao.
      let recipientCoverUrl = String(coverUrl || '').trim();
      if (toRecipient && !recipientCoverUrl) {
        const productId = String(order?.items?.[0]?.productId || '').trim();
        try {
          if (productId && collectionUrl) recipientCoverUrl = `${new URL(collectionUrl).origin}/capa/${encodeURIComponent(productId)}.png`;
        } catch { recipientCoverUrl = ''; }
      }
      const recipientCover = toRecipient && recipientCoverUrl
        ? `<p style="margin:26px 0 0;text-align:center;"><a href="${escapeHtml(collectionUrl || '')}" style="text-decoration:none;"><img src="${escapeHtml(recipientCoverUrl)}" alt="" width="480" style="display:block;width:100%;max-width:480px;height:auto;margin:0 auto;border:0;border-radius:28px;"></a></p>`
        : '';
      // Botoes de quem recebe o presente juntinhos, um embaixo do outro e
      // do mesmo tamanho: Baixar primeiro e Abrir minha colecao logo abaixo,
      // sem texto no meio. Largura fixa (encolhe no celular) para um nao
      // ficar mais largo que o outro por causa do texto.
      const recipientButton = (label, url, marginTop) => url && label
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="width:100%;max-width:300px;margin:${marginTop}px auto 0;border-collapse:separate;"><tr><td align="center" bgcolor="#2f1d27" style="border-radius:999px;background-color:#2f1d27;background-image:linear-gradient(#2f1d27,#2f1d27);"><a href="${escapeHtml(url)}" style="display:block;padding:16px 20px;color:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;letter-spacing:.04em;line-height:1.3;text-align:center;text-decoration:none;text-transform:uppercase;">${escapeHtml(label)}</a></td></tr></table>`
        : '';
      const recipientButtons = toRecipient
        ? recipientButton(buttonLabel, downloadUrl, 26) + recipientButton(giftTexts.collectionButton, collectionUrl, 12)
        : '';

      return send({
        toEmail: toRecipient ? giftRecipient.email : order?.customer?.email,
        toName: customerName,
        subject,
        tags: ['pretty-poison', toRecipient ? 'gift-received' : isGift ? 'gift-sent' : 'order-paid'],
        htmlContent: prettyEmail({
          preheader: confirmedText,
          greeting,
          lead: confirmedText,
          logoUrl,
          htmlLang: t.htmlLang,
          tagline: t.tagline,
          footerText: t.footer,
          variant: toRecipient ? 'gift' : '',
          bodyHtml: [
            paragraph(toRecipient ? giftTexts.body : isGift ? giftTexts.buyerBody : plural ? t.thanksPlural : t.thanksSingular, 22),
            ...(mensagemDestaque ? [mensagemDestaque] : []),
            recipientCover,
            itemsHtml,
            nota.html,
            ...(isGift && !toRecipient ? [] : [paragraph(t.downloadInstruction)]),
            recipientButtons,
          ].join(''),
          buttonLabel: isGift ? '' : buttonLabel,
          buttonUrl: isGift ? '' : downloadUrl,
          footerHtml: collectionHtml,
        }),
        textContent: `PRETTY POISON\nBy Elfka\n— ${t.tagline} —\n\n${greeting}\n\n${confirmedText}\n\n${toRecipient ? giftTexts.bodyText : isGift ? giftTexts.buyerBodyText : plural ? t.thanksTextPlural : t.thanksTextSingular}${toRecipient && giftMessage ? `\n\n${giftTexts.messageLabel}\n“${giftMessage}”\n— ${giftFrom}` : ''}${itemsText}\n${nota.texto}${isGift && !toRecipient ? '' : `\n\n${t.downloadInstructionText}\n\n${buttonLabel}: ${downloadUrl}`}${toRecipient ? `\n\n${giftTexts.collectionButton}: ${collectionUrl}` : ''}${toRecipient || !isGift ? collectionText : ''}\n\n${t.keepEmail}\n\n${t.footer}`,
      });
    },
  };
}
