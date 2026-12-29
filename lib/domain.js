import { createHash } from 'node:crypto';
import {
  hashPassword, newId, randomToken, safeEqual, signToken, verifyPassword, verifyToken,
} from './crypto.js';

export const CATALOG_PATH = 'system/catalog.json';
export const COUPONS_PATH = 'system/coupons.json';
// Total mínimo depois do desconto: Pix e cartão precisam de um valor real.
export const MIN_TOTAL_CENTS = 100;
export const orderPath = (id) => `system/orders/${id}.json`;
export const grantPath = (jti) => `system/grants/${jti}.json`;

const emailKey = (email) => createHash('sha256').update(normalizeEmail(email)).digest('hex');
export const accountPath = (email) => `system/accounts/${emailKey(email)}.json`;
export const customerOrdersPath = (email) => `system/customer-orders/${emailKey(email)}.json`;

// Site de teste (branch site-teste, Preview): igual ao oficial, mas com
// pagamento simulado e dados separados. Nunca vale em Production.
export function isTestSiteEnv(env = {}) {
  return env.VERCEL_ENV !== 'production' && env.VERCEL_GIT_COMMIT_REF === 'site-teste';
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Texto rico seguro (negrito, itálico, grifado): só tags de formatação
// simples sobrevivem, sem atributos. Texto puro antigo continua igual.
const RICH_TAGS = new Set(['b', 'strong', 'i', 'em', 'mark', 'br', 'p', 'ul', 'ol', 'li']);
export function sanitizeRichText(value) {
  const input = String(value || '');
  let out = '';
  let last = 0;
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g;
  let m;
  while ((m = tagRe.exec(input)) !== null) {
    out += escapeRichText(input.slice(last, m.index));
    const tag = m[1].toLowerCase();
    if (RICH_TAGS.has(tag)) {
      out += tag === 'br' ? '<br>' : (m[0].startsWith('</') ? `</${tag}>` : `<${tag}>`);
    }
    last = m.index + m[0].length;
  }
  out += escapeRichText(input.slice(last));
  return out.trim();
}
function escapeRichText(text) {
  return text.replace(/&(?!(amp|lt|gt|quot|#39|nbsp);)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function normalizeBenefits(value) {
  const lines = Array.isArray(value) ? value : String(value || '').split(/\r?\n/);
  return lines
    .map((line) => sanitizeRichText(String(line || '').trim().replace(/^[-•*]\s*/, '')).slice(0, 600))
    .filter((line) => line.replace(/<[^>]+>/g, '').trim())
    .slice(0, 100);
}

export const ALLOWED_FILE_TYPES = new Set([
  'video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/wave',
]);

// Capas dos áudios: imagem pequena, guardada no mesmo Blob privado, em
// products/covers/. É opcional: sem capa, a coleção mostra a marca da loja.
export const ALLOWED_COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_COVER_BYTES = 8 * 1024 * 1024;
export const COVER_PATH_PREFIX = 'products/covers/';
const COVER_EXTENSION_TYPES = {
  jpg: ['image/jpeg'], jpeg: ['image/jpeg'], png: ['image/png'], webp: ['image/webp'],
};

export function isCoverPathname(pathname) {
  return String(pathname || '').startsWith(COVER_PATH_PREFIX);
}

export class DomainError extends Error {
  constructor(code, status = 400, details = null) {
    super(code);
    this.code = code;
    this.status = status;
    // Detalhes seguros para a tela (ex.: quantidade de compras), sem dados pessoais.
    this.details = details;
  }
}

function intEnv(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new DomainError(`invalid_config_${name.toLowerCase()}`, 500);
  }
  return value;
}

export function configFromEnv(env = process.env) {
  if (env.VERCEL_ENV === 'production') {
    if (env.SEED_TEST_PRODUCT === 'true' || env.MERCADO_PAGO_TEST_APRO === 'true') {
      throw new DomainError('test_flag_in_production', 500);
    }
    if (String(env.TOKEN_SECRET || '').length < 32 || String(env.ADMIN_PASSWORD || '').length < 12) {
      throw new DomainError('weak_secret_in_production', 500);
    }
  }
  return {
    tokenSecret: env.TOKEN_SECRET || '',
    downloadTtlMs: intEnv(env, 'DOWNLOAD_TTL_HOURS', 48, 1, 720) * 3600_000,
    signedUrlTtlMs: intEnv(env, 'SIGNED_URL_TTL_MINUTES', 15, 1, 60) * 60_000,
    maxDownloads: intEnv(env, 'MAX_DOWNLOADS_PER_PRODUCT', 2, 1, 50),
    pixExpirationMinutes: intEnv(env, 'PIX_EXPIRATION_MINUTES', 30, 5, 1440),
    stripeExpirationMinutes: intEnv(env, 'STRIPE_EXPIRATION_MINUTES', 60, 30, 1440),
    seedTestProduct: env.SEED_TEST_PRODUCT === 'true' && !isTestSiteEnv(env),
    maxFileBytes: intEnv(env, 'MAX_FILE_MB', 250, 1, 1024) * 1024 * 1024,
  };
}

export function testProduct() {
  return {
    id: 'produto-teste',
    kind: 'ready',
    name: 'Produto de teste — não vender',
    description: 'Usado apenas para validar checkout, Pix e download.',
    benefits: [],
    usage: '',
    priceCents: 100,
    active: true,
    file: { pathname: 'products/produto-teste/arquivo-teste.mp4', contentType: 'video/mp4', sizeBytes: 1024 },
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export async function getCatalog(store, config) {
  const catalog = await store.getJson(CATALOG_PATH);
  if (catalog) {
    if (!Array.isArray(catalog.products)) throw new DomainError('catalog_invalid', 500);
    if (config.seedTestProduct && catalog.products.length === 0) {
      const seeded = { version: 1, products: [testProduct()] };
      await store.putJson(CATALOG_PATH, seeded, { allowOverwrite: true });
      return seeded;
    }
    return catalog;
  }
  const seeded = { version: 1, products: config.seedTestProduct ? [testProduct()] : [] };
  try {
    await store.putJson(CATALOG_PATH, seeded, { allowOverwrite: false });
    return seeded;
  } catch {
    const existing = await store.getJson(CATALOG_PATH);
    if (existing && Array.isArray(existing.products)) return existing;
    throw new DomainError('catalog_seed_failed', 500);
  }
}


// Arquivo que a cliente baixa HOJE: o arquivo atual do produto na loja.
// Se a Pretty trocou/comprimiu o vídeo, quem comprou antes baixa o novo,
// e o arquivo antigo sai da loja de verdade (vira lixo na Lixeira).
// Produto fora do catálogo: mantém o caminho gravado no pedido.
export async function resolveItemFilePathname(store, item) {
  const catalog = await store.getJson(CATALOG_PATH).catch(() => null);
  const product = (Array.isArray(catalog?.products) ? catalog.products : [])
    .find((candidate) => candidate.id === item?.productId);
  return product?.file?.pathname || item?.filePathname || null;
}

// Categorias da vitrine (as mesmas dos chips da loja). Uma por áudio,
// como nos cards fixos; vazio = aparece só em "Todos".
export const PRODUCT_CATEGORIES = ['Paixão', 'Prosperidade', 'Glamour', 'Mentalidade', 'Beleza', 'Outros'];

export function publicProduct(p) {
  return {
    id: p.id, kind: p.kind, name: p.name, description: sanitizeRichText(p.description),
    benefits: normalizeBenefits(p.benefits), usage: sanitizeRichText(p.usage),
    priceCents: p.priceCents, active: Boolean(p.active),
    duration: String(p.duration || ''), format: String(p.format || ''),
    category: PRODUCT_CATEGORIES.includes(p.category) ? p.category : '',
    coverUrl: p.cover?.pathname && isCoverPathname(p.cover.pathname)
      ? `/api/account?action=product-cover&productId=${encodeURIComponent(p.id)}`
      : null,
  };
}

export async function listPublicProducts(store, config) {
  const catalog = await getCatalog(store, config);
  return catalog.products.filter((p) => p.kind === 'ready' && p.active).map(publicProduct);
}


// ===== Cupons de desconto =====
// Guardados em system/coupons.json. Quem valida e calcula o desconto é
// sempre o servidor: o navegador só envia o código digitado.
export function normalizeCouponCode(code) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '');
}

export async function getCoupons(store) {
  const data = await store.getJson(COUPONS_PATH);
  const coupons = Array.isArray(data?.coupons) ? data.coupons : [];
  return coupons.filter((c) => c && normalizeCouponCode(c.code));
}

async function saveCoupons(store, coupons) {
  await store.putJson(COUPONS_PATH, { version: 1, coupons });
}

export function validateCouponInput(input = {}) {
  const code = normalizeCouponCode(input.code);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code)) throw new DomainError('invalid_coupon_code');
  const type = input.type === 'fixed' ? 'fixed' : input.type === 'percent' ? 'percent' : '';
  if (!type) throw new DomainError('invalid_coupon_type');
  const value = Number(input.value);
  if (type === 'percent' && (!Number.isInteger(value) || value < 1 || value > 100)) {
    throw new DomainError('invalid_coupon_value');
  }
  if (type === 'fixed' && (!Number.isInteger(value) || value < 1 || value > 100000)) {
    throw new DomainError('invalid_coupon_value');
  }
  let expiresAt = null;
  if (input.expiresAt) {
    const ms = Date.parse(input.expiresAt);
    if (!Number.isFinite(ms)) throw new DomainError('invalid_coupon_expiry');
    expiresAt = new Date(ms).toISOString();
  }
  let maxUses = null;
  if (input.maxUses !== null && input.maxUses !== undefined && input.maxUses !== '') {
    maxUses = Number(input.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100000) {
      throw new DomainError('invalid_coupon_max_uses');
    }
  }
  return { code, type, value, active: input.active !== false, expiresAt, maxUses };
}

export async function upsertCoupon({ store, input, now = Date.now() }) {
  const valid = validateCouponInput(input);
  const coupons = await getCoupons(store);
  const existing = coupons.find((c) => normalizeCouponCode(c.code) === valid.code);
  const coupon = {
    ...valid,
    createdAt: existing?.createdAt || new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  const next = existing
    ? coupons.map((c) => (normalizeCouponCode(c.code) === valid.code ? coupon : c))
    : [...coupons, coupon];
  await saveCoupons(store, next);
  return coupon;
}

export async function setCouponActive({ store, code, active, now = Date.now() }) {
  const normalized = normalizeCouponCode(code);
  const coupons = await getCoupons(store);
  const existing = coupons.find((c) => normalizeCouponCode(c.code) === normalized);
  if (!existing) throw new DomainError('coupon_not_found', 404);
  const coupon = { ...existing, active: Boolean(active), updatedAt: new Date(now).toISOString() };
  await saveCoupons(store, coupons.map((c) => (normalizeCouponCode(c.code) === normalized ? coupon : c)));
  return coupon;
}

export async function deleteCoupon({ store, code }) {
  const normalized = normalizeCouponCode(code);
  const coupons = await getCoupons(store);
  if (!coupons.some((c) => normalizeCouponCode(c.code) === normalized)) {
    throw new DomainError('coupon_not_found', 404);
  }
  await saveCoupons(store, coupons.filter((c) => normalizeCouponCode(c.code) !== normalized));
  return { code: normalized, deleted: true };
}

// Usos contam pedidos pagos e pendentes (reserva enquanto o Pix não vence),
// para o limite não estourar com compras ao mesmo tempo.
export async function countCouponUses(store, code) {
  const normalized = normalizeCouponCode(code);
  if (!normalized || typeof store.listJsonPaths !== 'function') return 0;
  const paths = await store.listJsonPaths('system/orders/');
  const orders = await Promise.all(paths.map((path) => store.getJson(path).catch(() => null)));
  return orders.filter((o) => o && normalizeCouponCode(o.couponCode) === normalized
    && ['paid', 'pending'].includes(o.status)).length;
}

export function couponDiscountCents(coupon, subtotalCents) {
  if (!coupon || !Number.isInteger(subtotalCents) || subtotalCents <= MIN_TOTAL_CENTS) return 0;
  const raw = coupon.type === 'percent'
    ? Math.floor((subtotalCents * coupon.value) / 100)
    : coupon.value;
  // Nunca zera nem negativa: sobra pelo menos o total mínimo.
  return Math.max(0, Math.min(raw, subtotalCents - MIN_TOTAL_CENTS));
}

// Conferência do cupom para a sacola/comprar e para criar o pedido.
// reason: not_found | inactive | expired | exhausted | no_discount
export async function previewCoupon({ store, code, subtotalCents, now = Date.now() }) {
  const normalized = normalizeCouponCode(code);
  const base = { code: normalized, subtotalCents, discountCents: 0, totalCents: subtotalCents };
  if (!normalized) return { ...base, valid: false, reason: 'not_found' };
  const coupons = await getCoupons(store);
  const coupon = coupons.find((c) => normalizeCouponCode(c.code) === normalized);
  if (!coupon) return { ...base, valid: false, reason: 'not_found' };
  if (!coupon.active) return { ...base, valid: false, reason: 'inactive' };
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < now) {
    return { ...base, valid: false, reason: 'expired' };
  }
  if (coupon.maxUses && (await countCouponUses(store, normalized)) >= coupon.maxUses) {
    return { ...base, valid: false, reason: 'exhausted' };
  }
  const discountCents = couponDiscountCents(coupon, subtotalCents);
  if (discountCents <= 0) return { ...base, valid: false, reason: 'no_discount' };
  return {
    ...base, valid: true, reason: null,
    type: coupon.type, value: coupon.value,
    discountCents, totalCents: subtotalCents - discountCents,
  };
}

export async function listCouponsWithUses(store) {
  const coupons = await getCoupons(store);
  const withUses = [];
  for (const coupon of coupons) {
    withUses.push({ ...coupon, code: normalizeCouponCode(coupon.code), usedCount: await countCouponUses(store, coupon.code) });
  }
  return withUses.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
}

// ===== Novidades por e-mail =====
// Uma inscrição por e-mail em system/newsletter/<hash>.json (mesmo padrão
// das contas): inscrever de novo com o mesmo e-mail atualiza nome/idioma
// sem duplicar e mantém a data da primeira inscrição. A lista é privada:
// só a aba Novidades do Admin (logada) enxerga nome, e-mail e data.
export const NEWSLETTER_PREFIX = 'system/newsletter/';
export const newsletterPath = (email) => `${NEWSLETTER_PREFIX}${emailKey(email)}.json`;

export function validateNewsletterInput(input = {}) {
  const name = String(input.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const email = normalizeEmail(input.email);
  if (name.length < 2 || name.length > 120) throw new DomainError('invalid_name');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError('invalid_email');
  }
  if (input.consent !== true) throw new DomainError('consent_required');
  const language = ['pt', 'en', 'es'].includes(input.language) ? input.language : 'pt';
  return { name, email, language };
}

export async function subscribeNewsletter({ store, input, now = Date.now() }) {
  const valid = validateNewsletterInput(input);
  const path = newsletterPath(valid.email);
  const existing = await store.getJson(path);
  const subscriber = {
    name: valid.name,
    email: valid.email,
    language: valid.language,
    createdAt: existing?.createdAt || new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  await store.putJson(path, subscriber);
  return subscriber;
}


function validateCustomer(customer = {}) {
  const name = String(customer.name || '').trim();
  const email = normalizeEmail(customer.email);
  const whatsapp = String(customer.whatsapp || '').trim();
  if (name.length < 2 || name.length > 120) throw new DomainError('invalid_name');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainError('invalid_email');
  if (whatsapp && (whatsapp.length > 32 || whatsapp.replace(/\D/g, '').length < 10)) throw new DomainError('invalid_whatsapp');
  return { name, email, whatsapp: whatsapp || null };
}

// Dona do áudio: numa compra-presente é a presenteada; senão, quem comprou.
export function orderOwnerEmail(order) {
  return normalizeEmail(order?.giftRecipient?.email || order?.customer?.email);
}

function validateGift(gift, buyer) {
  if (gift == null || gift === false) return null;
  if (typeof gift !== 'object') throw new DomainError('invalid_gift');
  const recipientName = String(gift.recipientName || '').replace(/\s+/g, ' ').trim();
  const recipientEmail = normalizeEmail(gift.recipientEmail);
  const fromName = String(gift.fromName || buyer.name || '').replace(/\s+/g, ' ').trim();
  const message = String(gift.message || '').trim();
  if (recipientName.length < 2 || recipientName.length > 120) throw new DomainError('invalid_gift_recipient_name');
  if (recipientEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) throw new DomainError('invalid_gift_recipient_email');
  if (recipientEmail === buyer.email) throw new DomainError('gift_same_email');
  if (fromName.length < 2 || fromName.length > 80) throw new DomainError('gift_from_required');
  if (message.length > 300) throw new DomainError('invalid_gift_message');
  return { recipientName, recipientEmail, fromName, message: message || null };
}

export async function indexOrderForCustomer(store, order) {
  const email = orderOwnerEmail(order);
  if (!email || !order?.id) return;
  const path = customerOrdersPath(email);
  const current = await store.getJson(path);
  const orderIds = Array.isArray(current?.orderIds) ? current.orderIds : [];
  if (!orderIds.includes(order.id)) orderIds.push(order.id);
  await store.putJson(path, {
    email,
    orderIds,
    updatedAt: new Date().toISOString(),
  });
}

export async function createCheckout({
  store, payment, stripe, config, customer, itemIds, idempotencyKey,
  paymentMethod = 'pix', publicBaseUrl = '', now = Date.now(), language = '', couponCode = '', gift = null,
}) {
  if (!config.tokenSecret) throw new DomainError('token_secret_not_configured', 503);
  if (!['pix', 'stripe'].includes(paymentMethod)) {
    throw new DomainError('invalid_payment_method');
  }
  if (paymentMethod === 'stripe' && !stripe?.configured) {
    throw new DomainError('stripe_not_configured', 503);
  }
  const buyer = validateCustomer(customer);
  const presente = validateGift(gift, buyer);
  if (presente) { const contaPresente = await store.getJson(accountPath(presente.recipientEmail)); if (!contaPresente) throw new DomainError('gift_recipient_no_account', 400); }
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.length > 20) throw new DomainError('empty_cart');
  const uniqueIds = [...new Set(itemIds.map(String))];
  let checkoutIndexPath = null;
  let checkoutFingerprint = null;
  if (idempotencyKey) {
    const key = String(idempotencyKey);
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw new DomainError('invalid_idempotency_key');
    checkoutFingerprint = createHash('sha256')
      .update(JSON.stringify({ buyer, presente, paymentMethod, uniqueIds: [...uniqueIds].sort(), couponCode: normalizeCouponCode(couponCode) })).digest('hex');
    checkoutIndexPath = `system/checkout-index/${createHash('sha256').update(key).digest('hex')}.json`;
    const existingIndex = await store.getJson(checkoutIndexPath);
    if (existingIndex?.orderId) {
      if (existingIndex.fingerprint !== checkoutFingerprint) {
        throw new DomainError('idempotency_key_reused', 409);
      }
      const existing = await store.getJson(orderPath(existingIndex.orderId));
      if (existing) return { order: existing, accessToken: orderAccessToken(existing.id, config, now), reused: true };
    }
  }
  const catalog = await getCatalog(store, config);
  const byId = new Map(catalog.products.map((p) => [p.id, p]));
  const items = uniqueIds.map((id) => {
    const p = byId.get(id);
    if (!p) throw new DomainError('product_not_found', 404);
    // Separação dura: encomendas/combos nunca entram neste fluxo.
    if (p.kind !== 'ready') throw new DomainError('custom_product_not_allowed');
    if (!p.active) throw new DomainError('product_inactive');
    if (!p.file?.pathname) throw new DomainError('product_file_missing', 409);
    if (!Number.isInteger(p.priceCents) || p.priceCents <= 0) throw new DomainError('invalid_price', 409);
    return { productId: p.id, name: p.name, priceCents: p.priceCents, filePathname: p.file.pathname };
  });
  const subtotalCents = items.reduce((sum, i) => sum + i.priceCents, 0);
  // Cupom conferido no servidor: código inválido/inativo/expirado/esgotado
  // não cria pedido com desconto; a cliente pode seguir sem o cupom.
  let discountCents = 0;
  let appliedCoupon = null;
  if (normalizeCouponCode(couponCode)) {
    const preview = await previewCoupon({ store, code: couponCode, subtotalCents, now });
    if (!preview.valid) throw new DomainError(`coupon_${preview.reason}`);
    discountCents = preview.discountCents;
    appliedCoupon = preview.code;
  }
  const totalCents = subtotalCents - discountCents;
  const order = {
    id: newId('ord'),
    status: 'pending',
    customer: buyer,
    items,
    subtotalCents,
    discountCents,
    couponCode: appliedCoupon,
    totalCents,
    currency: 'BRL',
    paymentMethod,
    // Idioma que a cliente usou na loja (pt/en/es), para o e-mail de compra.
    language: ['pt', 'en', 'es'].includes(language) ? language : null,
    // Compra-presente: customer é quem paga; o áudio é da presenteada.
    ...(presente ? {
      gift: true,
      giftFrom: presente.fromName,
      giftRecipient: { name: presente.recipientName, email: presente.recipientEmail },
      giftMessage: presente.message,
    } : {}),
    payment: null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    paidAt: null,
  };
  await store.putJson(orderPath(order.id), order);
  await indexOrderForCustomer(store, order);
  if (checkoutIndexPath) {
    await store.putJson(checkoutIndexPath, { orderId: order.id, fingerprint: checkoutFingerprint });
  }

  if (paymentMethod === 'stripe') {
    const base = String(publicBaseUrl || '').replace(/\/+$/, '');
    if (!/^https:\/\/[^\s]+$/.test(base)) {
      order.status = 'cancelled';
      order.payment = { provider: 'stripe', status: 'creation_failed' };
      order.updatedAt = new Date(now).toISOString();
      await store.putJson(orderPath(order.id), order).catch(() => {});
      throw new DomainError('public_base_url_not_configured', 503);
    }
    let session;
    try {
      session = await stripe.createCheckoutSession({
        order,
        // Sem token do pedido na URL enviada à Stripe: a página guarda o
        // token no aparelho antes de redirecionar; e-mail/coleção recuperam.
        successUrl: `${base}/checkout.html?order=${encodeURIComponent(order.id)}&stripe=return&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${base}/checkout.html?order=${encodeURIComponent(order.id)}&stripe=cancelled`,
        expiresAt: new Date(now + (config.stripeExpirationMinutes || 60) * 60_000),
        idempotencyKey: `pretty-poison-${order.id}`,
      });
      if (!session?.id || !session?.url) {
        throw new DomainError('provider_invalid_response', 502);
      }
      validateStripeSessionForOrder(session, order);
    } catch (error) {
      order.status = 'cancelled';
      order.payment = { provider: 'stripe', status: 'creation_failed' };
      order.updatedAt = new Date(now).toISOString();
      await store.putJson(orderPath(order.id), order).catch(() => {});
      throw error;
    }
    order.payment = {
      provider: 'stripe',
      providerOrderId: session.id,
      providerPaymentId: session.paymentIntentId || null,
      chargeId: null,
      status: session.paymentStatus || session.status || 'unpaid',
      sessionStatus: session.status || null,
      redirectUrl: session.url,
      expiresAt: session.expiresAt || null,
      presentmentAmount: session.presentmentAmount,
      presentmentCurrency: session.presentmentCurrency,
    };
    order.updatedAt = new Date(now).toISOString();
    await store.putJson(orderPath(order.id), order);
    await indexStripePaymentIds(store, order);
    return { order, accessToken: orderAccessToken(order.id, config, now) };
  }

  let pix;
  try {
    pix = await payment.createPixOrder({
      order,
      expiresAt: new Date(now + config.pixExpirationMinutes * 60_000),
      idempotencyKey: order.id,
    });
    if (!pix?.providerOrderId || !(pix.qrCode || pix.ticketUrl)) {
      throw new DomainError('provider_invalid_response', 502);
    }
  } catch (error) {
    order.status = 'cancelled';
    order.payment = { provider: 'mercado_pago', status: 'creation_failed' };
    order.updatedAt = new Date(now).toISOString();
    await store.putJson(orderPath(order.id), order).catch(() => {});
    throw error;
  }
  order.payment = {
    provider: 'mercado_pago',
    providerOrderId: pix.providerOrderId,
    providerPaymentId: pix.providerPaymentId || null,
    status: pix.status || 'pending',
    qrCode: pix.qrCode || null,
    qrCodeBase64: pix.qrCodeBase64 || null,
    ticketUrl: pix.ticketUrl || null,
    // A API de Orders não documenta expiração configurável de forma consistente;
    // expiresAt aqui é só o prazo exibido/esperado, não garantia do provedor.
    expiresAt: pix.expiresAt || null,
  };
  order.updatedAt = new Date(now).toISOString();
  await store.putJson(orderPath(order.id), order);
  await store.putJson(`system/payment-index/${pix.providerOrderId}.json`, { orderId: order.id });
  if (pix.providerPaymentId) {
    await store.putJson(`system/payment-index/${pix.providerPaymentId}.json`, { orderId: order.id });
  }

  return { order, accessToken: orderAccessToken(order.id, config, now) };
}

export function orderAccessToken(orderId, config, now = Date.now(), { giftRecipient = false } = {}) {
  return signToken({ typ: 'order', orderId, ...(giftRecipient ? { giftRecipient: true } : {}), exp: now + 30 * 24 * 3600_000 }, config.tokenSecret);
}

export async function getOrderForCustomer({ store, config, orderId, accessToken, now = Date.now() }) {
  const payload = verifyToken(accessToken, config.tokenSecret, now);
  if (!payload || payload.typ !== 'order' || payload.orderId !== orderId) {
    throw new DomainError('invalid_order_token', 403);
  }
  const order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  return order;
}

export function publicOrder(order) {
  return {
    id: order.id,
    status: order.status,
    subtotalCents: Number.isInteger(order.subtotalCents) ? order.subtotalCents : order.totalCents,
    discountCents: Number.isInteger(order.discountCents) ? order.discountCents : 0,
    couponCode: order.couponCode || null,
    totalCents: order.totalCents,
    currency: order.currency,
    items: order.items.map(({ productId, name, priceCents }) => ({ productId, name, priceCents })),
    paymentMethod: order.paymentMethod || order.payment?.provider || 'pix',
    payment: order.payment ? {
      provider: order.payment.provider || null,
      status: order.payment.status || null,
      redirectUrl: order.status === 'pending' && order.payment.provider === 'stripe'
        ? order.payment.redirectUrl || null
        : null,
      expiresAt: order.payment.expiresAt || null,
    } : null,
    pix: order.status === 'pending' && order.payment?.provider !== 'stripe' && order.payment ? {
      qrCode: order.payment.qrCode,
      qrCodeBase64: order.payment.qrCodeBase64,
      ticketUrl: order.payment.ticketUrl,
      expiresAt: order.payment.expiresAt,
    } : null,
    gift: order.giftRecipient ? {
      recipientName: order.giftRecipient.name,
      recipientEmail: order.giftRecipient.email,
      fromName: order.giftFrom || null,
      message: order.giftMessage || null,
    } : null,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
  };
}

// Aplica o estado confirmado no provedor. Idempotente: repetir o mesmo
// webhook/consulta não duplica liberação nem muda paidAt.
export async function applyProviderStatus({ store, orderId, providerStatus, providerStatusDetail, now = Date.now() }) {
  const order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  const normalized = normalizeStatus(providerStatus, providerStatusDetail);
  if (order.status === normalized) return { order, changed: false };
  // Transições monotônicas: nunca voltar para pending nem sair de refunded;
  // paid só sai para refunded/disputed. Disputa ganha pode restaurar paid;
  // disputa perdida vira refunded. Reembolso total é terminal.
  if (order.status === 'refunded') return { order, changed: false };
  if (order.status === 'paid' && !['refunded', 'disputed'].includes(normalized)) {
    return { order, changed: false };
  }
  if (order.status === 'disputed' && !['paid', 'refunded'].includes(normalized)) {
    return { order, changed: false };
  }
  if (normalized === 'pending' && order.status !== 'pending') return { order, changed: false };
  if (['expired', 'cancelled'].includes(order.status) && !['paid', 'refunded', 'disputed'].includes(normalized)) {
    return { order, changed: false };
  }
  order.status = normalized;
  if (order.payment) order.payment.status = providerStatus;
  if (normalized === 'paid' && !order.paidAt) order.paidAt = new Date(now).toISOString();
  order.updatedAt = new Date(now).toISOString();
  await store.putJson(orderPath(order.id), order);
  if (normalized === 'paid') await indexOrderForCustomer(store, order);
  return { order, changed: true };
}

export function normalizeStatus(status, statusDetail = '') {
  const s = String(status || '').toLowerCase();
  const d = String(statusDetail || '').toLowerCase();
  if (s === 'refunded' || s === 'charged_back' || d === 'refunded' || d === 'charged_back') return 'refunded';
  if (s === 'disputed' || d === 'disputed') return 'disputed';
  if (s === 'paid') return 'paid';
  // API de Orders: só processed/accredited é pagamento liberável.
  if (s === 'processed' && d === 'accredited') return 'paid';
  if (d === 'expired' || s === 'expired') return 'expired';
  if (['cancelled', 'canceled', 'rejected', 'failed'].includes(s)) return 'cancelled';
  return 'pending';
}

function stripeId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{3,200}$/.test(value)
    ? value
    : null;
}

export async function indexStripePaymentIds(store, order) {
  if (order?.payment?.provider !== 'stripe' || !order.id) return;
  const ids = [
    order.payment.providerOrderId,
    order.payment.providerPaymentId,
    order.payment.chargeId,
    order.payment.disputeId,
  ].map(stripeId).filter(Boolean);
  for (const id of [...new Set(ids)]) {
    await store.putJson(`system/payment-index/${id}.json`, { orderId: order.id });
  }
}

export function validateStripeSessionForOrder(session, order) {
  if (!session?.id || session.id !== order.payment?.providerOrderId
      && order.payment?.providerOrderId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (session.mode && session.mode !== 'payment') {
    throw new DomainError('provider_mode_mismatch', 409);
  }
  if (session.clientReferenceId !== order.id
      && session.metadata?.order_id !== order.id) {
    throw new DomainError('provider_reference_mismatch', 409);
  }
  if (session.amountTotal !== order.totalCents) {
    throw new DomainError('provider_amount_mismatch', 409);
  }
  if (session.currency !== 'BRL' || order.currency !== 'BRL') {
    throw new DomainError('provider_currency_mismatch', 409);
  }
}

function validateStripePaymentIntent(intent, order) {
  if (!intent?.id) throw new DomainError('provider_order_mismatch', 409);
  if (order.payment?.providerPaymentId
      && intent.id !== order.payment.providerPaymentId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (intent.metadata?.order_id && intent.metadata.order_id !== order.id) {
    throw new DomainError('provider_reference_mismatch', 409);
  }
  if (intent.amount !== order.totalCents) {
    throw new DomainError('provider_amount_mismatch', 409);
  }
  if (intent.currency !== 'BRL') {
    throw new DomainError('provider_currency_mismatch', 409);
  }
}

function validateStripeCharge(charge, order) {
  if (!charge?.id) throw new DomainError('provider_order_mismatch', 409);
  if (order.payment?.chargeId && charge.id !== order.payment.chargeId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (order.payment?.providerPaymentId && charge.paymentIntentId
      && charge.paymentIntentId !== order.payment.providerPaymentId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (charge.metadata?.order_id && charge.metadata.order_id !== order.id) {
    throw new DomainError('provider_reference_mismatch', 409);
  }
  if (charge.amount !== order.totalCents) {
    throw new DomainError('provider_amount_mismatch', 409);
  }
  if (charge.currency !== 'BRL') {
    throw new DomainError('provider_currency_mismatch', 409);
  }
}

async function saveStripePaymentDetails(store, order, details) {
  const current = await store.getJson(orderPath(order.id));
  if (!current || current.payment?.provider !== 'stripe') return current || order;
  current.payment = { ...current.payment, ...details };
  current.updatedAt = new Date().toISOString();
  await store.putJson(orderPath(current.id), current);
  await indexStripePaymentIds(store, current);
  return current;
}

export async function refreshStripeOrder({
  store, stripe, orderId, now = Date.now(), force = false,
}) {
  let order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  if (order.payment?.provider !== 'stripe' || !order.payment.providerOrderId) {
    return order;
  }
  if (order.status === 'refunded') return order;
  if (!stripe?.enabled) throw new DomainError('stripe_not_configured', 503);

  // Nunca liberar pelo retorno success nem pelo corpo do webhook: sessão,
  // PaymentIntent e cobrança são reconsultados na Stripe e conferidos
  // contra pedido, valor BRL e moeda do servidor.
  const session = await stripe.getCheckoutSession(order.payment.providerOrderId);
  validateStripeSessionForOrder(session, order);
  let intent = null;
  let charge = null;
  const paymentIntentId = stripeId(session.paymentIntentId)
    || stripeId(order.payment.providerPaymentId);
  if (paymentIntentId) {
    intent = await stripe.getPaymentIntent(paymentIntentId);
    validateStripePaymentIntent(intent, order);
    const chargeId = stripeId(intent.latestChargeId) || stripeId(order.payment.chargeId);
    if (chargeId) {
      charge = await stripe.getCharge(chargeId);
      validateStripeCharge(charge, order);
    }
  }

  order = await saveStripePaymentDetails(store, order, {
    providerPaymentId: paymentIntentId || order.payment.providerPaymentId || null,
    chargeId: charge?.id || order.payment.chargeId || null,
    sessionStatus: session.status || null,
    status: session.paymentStatus || intent?.status || session.status || order.payment.status,
    redirectUrl: session.url || order.payment.redirectUrl || null,
    expiresAt: session.expiresAt || order.payment.expiresAt || null,
    presentmentAmount: session.presentmentAmount ?? intent?.presentmentAmount ?? null,
    presentmentCurrency: session.presentmentCurrency ?? intent?.presentmentCurrency ?? null,
    amountRefunded: charge?.amountRefunded ?? order.payment.amountRefunded ?? 0,
  });

  let normalized = 'pending';
  if (charge && (charge.refunded || charge.amountRefunded >= charge.amount)) {
    normalized = 'refunded';
  } else if (charge?.disputed) {
    normalized = 'disputed';
  } else if (session.status === 'complete' && session.paymentStatus === 'paid'
      && (!intent || intent.status === 'succeeded')) {
    normalized = 'paid';
  } else if (session.status === 'expired') {
    normalized = 'expired';
  } else if (intent?.status === 'canceled' && session.status !== 'open') {
    normalized = 'cancelled';
  } else if (session.status === 'complete' && session.paymentStatus === 'unpaid'
      && force) {
    // async_payment_failed chega com force=true pelo webhook. Sem force,
    // complete/unpaid continua pendente para método de confirmação tardia.
    normalized = 'cancelled';
  }

  const { order: updated } = await applyProviderStatus({
    store,
    orderId,
    providerStatus: normalized,
    providerStatusDetail: normalized,
    now,
  });
  return updated;
}

export async function applyStripeChargeStatus({
  store, stripe, orderId, chargeId, now = Date.now(),
}) {
  let order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  if (order.payment?.provider !== 'stripe') return order;
  if (!stripe?.enabled) throw new DomainError('stripe_not_configured', 503);
  const charge = await stripe.getCharge(chargeId);
  // Se ainda não conhecíamos a cobrança, a ligação precisa vir do
  // PaymentIntent/metadata reconsultados, não só do corpo do webhook.
  if (!order.payment.chargeId) {
    if (charge.metadata?.order_id === order.id) {
      // metadata reconsultada na Stripe basta junto de valor/moeda abaixo.
    } else if (charge.paymentIntentId
        && charge.paymentIntentId === order.payment.providerPaymentId) {
      // PaymentIntent já ligado ao pedido.
    } else {
      throw new DomainError('provider_order_mismatch', 409);
    }
  }
  validateStripeCharge(charge, order);
  order = await saveStripePaymentDetails(store, order, {
    chargeId: charge.id,
    providerPaymentId: charge.paymentIntentId || order.payment.providerPaymentId || null,
    amountRefunded: charge.amountRefunded,
    status: charge.refunded || charge.amountRefunded >= charge.amount
      ? 'refunded'
      : charge.disputed ? 'disputed' : order.payment.status,
  });
  if (charge.refunded || charge.amountRefunded >= charge.amount) {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'refunded', providerStatusDetail: 'refunded', now,
    })).order;
  }
  if (charge.disputed) {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'disputed', providerStatusDetail: 'disputed', now,
    })).order;
  }
  return order;
}

export async function applyStripeDisputeStatus({
  store, stripe, orderId, disputeId, now = Date.now(),
}) {
  let order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  if (order.payment?.provider !== 'stripe') return order;
  if (!stripe?.enabled) throw new DomainError('stripe_not_configured', 503);
  const dispute = await stripe.getDispute(disputeId);
  if (!dispute?.id || dispute.id !== disputeId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (dispute.currency && dispute.currency !== 'BRL') {
    throw new DomainError('provider_currency_mismatch', 409);
  }
  let charge = null;
  if (dispute.chargeId) {
    charge = await stripe.getCharge(dispute.chargeId);
    if (!order.payment.chargeId
        && charge.metadata?.order_id !== order.id
        && charge.paymentIntentId !== order.payment.providerPaymentId) {
      throw new DomainError('provider_order_mismatch', 409);
    }
    validateStripeCharge(charge, order);
  } else if (dispute.paymentIntentId !== order.payment.providerPaymentId
      && dispute.metadata?.order_id !== order.id) {
    throw new DomainError('provider_order_mismatch', 409);
  }

  order = await saveStripePaymentDetails(store, order, {
    disputeId: dispute.id,
    disputeStatus: dispute.status,
    chargeId: charge?.id || dispute.chargeId || order.payment.chargeId || null,
    providerPaymentId: dispute.paymentIntentId
      || charge?.paymentIntentId
      || order.payment.providerPaymentId
      || null,
    amountRefunded: charge?.amountRefunded ?? order.payment.amountRefunded ?? 0,
  });

  if (charge && (charge.refunded || charge.amountRefunded >= charge.amount)) {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'refunded', providerStatusDetail: 'refunded', now,
    })).order;
  }
  if (['needs_response', 'under_review'].includes(dispute.status)) {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'disputed', providerStatusDetail: 'disputed', now,
    })).order;
  }
  if (dispute.status === 'lost') {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'refunded', providerStatusDetail: 'charged_back', now,
    })).order;
  }
  if (['won', 'warning_closed'].includes(dispute.status)
      && order.status === 'disputed') {
    return (await applyProviderStatus({
      store, orderId, providerStatus: 'paid', providerStatusDetail: 'paid', now,
    })).order;
  }
  return order;
}

export async function refreshOrderFromProvider({
  store, payment, stripe, orderId, now = Date.now(), force = false,
}) {
  const order = await store.getJson(orderPath(orderId));
  if (!order) throw new DomainError('order_not_found', 404);
  if (order.payment?.provider === 'stripe') {
    return refreshStripeOrder({ store, stripe, orderId, now, force });
  }
  if (!order.payment?.providerOrderId) return order;
  // Polling pode pular pedido pago; webhook usa force para aplicar reembolso.
  if (order.status === 'paid' && !force) return order;
  if (order.status === 'refunded') return order;
  const remote = await payment.getOrder(order.payment.providerOrderId);
  // Nunca liberar por payload solto: status vem da consulta ao provedor e
  // ID/referência/valor precisam bater com o pedido local (fail-closed).
  if (remote.providerOrderId !== order.payment.providerOrderId) {
    throw new DomainError('provider_order_mismatch', 409);
  }
  if (remote.externalReference !== order.id) {
    throw new DomainError('provider_reference_mismatch', 409);
  }
  if (remote.totalCents !== order.totalCents) {
    throw new DomainError('provider_amount_mismatch', 409);
  }
  if (remote.currency && remote.currency !== order.currency) {
    throw new DomainError('provider_currency_mismatch', 409);
  }
  const { order: updated } = await applyProviderStatus({
    store, orderId, providerStatus: remote.status,
    providerStatusDetail: remote.statusDetail, now,
  });
  return updated;
}

export async function createDownloadLinks({ store, config, orderId, accessToken, now = Date.now() }) {
  const order = await getOrderForCustomer({ store, config, orderId, accessToken, now });
  if (order.status !== 'paid') throw new DomainError('order_not_paid', 403);
  // Presente: baixar e so da pessoa presenteada; quem pagou nao baixa.
  if (order.giftRecipient?.email) {
    const payload = verifyToken(accessToken, config.tokenSecret, now);
    if (!payload?.giftRecipient) throw new DomainError('gift_download_recipient_only', 403);
  }
  const paidAtMs = order.paidAt ? Date.parse(order.paidAt) : now;
  const links = [];
  for (const item of order.items) {
    // Grant único e determinístico por (pedido, produto): reemitir o link não
    // reseta contagem nem renova a expiração (ancorada em paidAt + TTL).
    const jti = `grant_${createHash('sha256').update(`${order.id}:${item.productId}`).digest('base64url')}`;
    const filePathname = await resolveItemFilePathname(store, item);
    let grant = await store.getJson(grantPath(jti));
    if (grant && filePathname && grant.filePathname !== filePathname) {
      grant.filePathname = filePathname;
      await store.putJson(grantPath(jti), grant);
    }
    if (!grant) {
      grant = {
        jti, orderId: order.id, productId: item.productId,
        filePathname, count: 0,
        maxDownloads: config.maxDownloads,
        exp: (Number.isFinite(paidAtMs) ? paidAtMs : now) + config.downloadTtlMs,
        createdAt: new Date(now).toISOString(),
      };
      await store.putJson(grantPath(jti), grant);
    }
    if (grant.orderId !== order.id || grant.productId !== item.productId) {
      throw new DomainError('grant_mismatch', 409);
    }
    const token = signToken(
      { typ: 'download', jti, orderId: order.id, productId: item.productId, exp: grant.exp },
      config.tokenSecret,
    );
    links.push({
      productId: item.productId, name: item.name, token,
      expiresAt: new Date(grant.exp).toISOString(),
      maxDownloads: grant.maxDownloads,
      remainingDownloads: Math.max(0, grant.maxDownloads - grant.count),
    });
  }
  return links;
}

const DOWNLOAD_EXTENSIONS = new Set(['mp4', 'mov', 'mp3', 'm4a', 'wav']);

export function downloadFilename(name, filePathname) {
  const rawExtension = String(filePathname || '').split('.').pop()?.toLowerCase();
  const extension = DOWNLOAD_EXTENSIONS.has(rawExtension) ? rawExtension : 'bin';
  let base = String(name || '')
    .replace(/[\\/\u0000-\u001f\u007f<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+/g, '')
    .replace(/[. ]+$/g, '');
  if (base.toLowerCase().endsWith(`.${extension}`)) {
    base = base.slice(0, -(extension.length + 1)).trim();
  }
  base = (base || 'audio').slice(0, 100).trim().replace(/[. ]+$/g, '') || 'audio';
  return `${base}.${extension}`;
}

export function contentDispositionAttachment(filename) {
  const clean = String(filename || 'audio.bin').replace(/["\\\r\n]/g, ' ').trim() || 'audio.bin';
  const ascii = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '-').replace(/\s+/g, ' ').trim() || 'audio.bin';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

const downloadSessionHash = (sessionId) => createHash('sha256')
  .update(String(sessionId || '')).digest('hex');

// Autoriza sem consumir a contagem. Com sessionId, é a retomada/Range do
// download já contado; sem sessionId, o handler confirma o arquivo e só
// então chama commitGrantDownload.
export async function authorizeGrantDownload({
  store, config, token, sessionId = '', now = Date.now(),
}) {
  const payload = verifyToken(token, config.tokenSecret, now);
  if (!payload || payload.typ !== 'download' || typeof payload.jti !== 'string') {
    throw new DomainError('invalid_download_token', 403);
  }
  const grant = await store.getJson(grantPath(payload.jti));
  if (!grant || grant.orderId !== payload.orderId || grant.productId !== payload.productId) {
    throw new DomainError('grant_not_found', 403);
  }
  if (!Number.isFinite(grant.exp) || grant.exp <= now) throw new DomainError('download_expired', 410);
  if (!Number.isInteger(grant.count) || !Number.isInteger(grant.maxDownloads) || grant.maxDownloads <= 0) {
    throw new DomainError('grant_invalid', 409);
  }
  const order = await store.getJson(orderPath(grant.orderId));
  if (!order || order.status !== 'paid') throw new DomainError('order_not_paid', 403);
  const item = order.items?.find((candidate) => candidate.productId === grant.productId);
  const filePathname = item ? await resolveItemFilePathname(store, item) : null;
  if (!item?.filePathname || !filePathname) {
    throw new DomainError('grant_not_found', 403);
  }
  if (grant.filePathname !== filePathname) {
    grant.filePathname = filePathname;
    await store.putJson(grantPath(grant.jti), grant).catch(() => {});
  }

  let resumed = false;
  if (sessionId) {
    const active = grant.activeDownload;
    if (!active?.sessionHash || !safeEqual(active.sessionHash, downloadSessionHash(sessionId))
        || !Number.isFinite(active.expiresAt) || active.expiresAt <= now) {
      throw new DomainError('download_session_expired', 410);
    }
    resumed = true;
  } else if (grant.count >= grant.maxDownloads) {
    throw new DomainError('download_limit_reached', 410);
  }

  return {
    kind: 'grant',
    grant,
    order,
    item,
    filePathname: grant.filePathname,
    filename: downloadFilename(item.name, grant.filePathname),
    resumed,
    remainingDownloads: Math.max(0, grant.maxDownloads - grant.count),
  };
}

export async function commitGrantDownload({ store, config, authorized, now = Date.now() }) {
  const grant = authorized?.grant;
  if (!grant?.jti || authorized.resumed) throw new DomainError('grant_invalid', 409);
  if (grant.count >= grant.maxDownloads) throw new DomainError('download_limit_reached', 410);
  const sessionId = randomToken();
  grant.count += 1;
  grant.lastDownloadAt = new Date(now).toISOString();
  grant.activeDownload = {
    sessionHash: downloadSessionHash(sessionId),
    startedAt: grant.lastDownloadAt,
    // Janela curta para o aparelho retomar com Range sem contar de novo.
    expiresAt: Math.min(grant.exp, now + config.signedUrlTtlMs),
  };
  await store.putJson(grantPath(grant.jti), grant);
  return {
    sessionId,
    remainingDownloads: Math.max(0, grant.maxDownloads - grant.count),
  };
}

// Compatibilidade interna: autoriza e consome um download do grant.
export async function redeemDownload({ store, config, token, now = Date.now() }) {
  const authorized = await authorizeGrantDownload({ store, config, token, now });
  const committed = await commitGrantDownload({ store, config, authorized, now });
  return { ...authorized, ...committed, remaining: committed.remainingDownloads };
}

// ===== Minha coleção (conta da cliente) =====
// A conta pode entrar antes de confirmar o e-mail, mas só enxerga/baixa
// compras depois da confirmação. Contas antigas de teste, criadas antes
// deste fluxo, seguem o mesmo caminho: login liberado e reenvio disponível
// na Minha coleção, sem reivindicar compras enquanto não confirmarem.
const ACCOUNT_SESSION_MS = 30 * 24 * 3600_000;
export const EMAIL_CONFIRMATION_TTL_MS = 24 * 3600_000;
export const EMAIL_CONFIRMATION_RESEND_MS = 60_000;
export const PASSWORD_RESET_TTL_MS = 60 * 60_000;
export const PASSWORD_RESET_RESEND_MS = 60_000;
const passwordResetPath = (tokenHash) => `system/password-reset/${tokenHash}.json`;
const emailVerificationPath = (tokenHash) => `system/email-verification/${tokenHash}.json`;
const hashVerificationToken = (token) => createHash('sha256').update(String(token)).digest('hex');
let dummyPasswordHashPromise;

function validateAccountInput({ name, email, password } = {}, { requireName = false } = {}) {
  const cleanName = String(name || '').trim();
  const cleanEmail = normalizeEmail(email);
  const cleanPassword = String(password || '');
  if ((requireName && cleanName.length < 2) || cleanName.length > 120) {
    throw new DomainError('invalid_account');
  }
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new DomainError('invalid_account');
  }
  if (cleanPassword.length < 8 || cleanPassword.length > 128) {
    throw new DomainError('invalid_account');
  }
  return { name: cleanName, email: cleanEmail, password: cleanPassword };
}

function requireAccountSecret(config) {
  if (String(config?.tokenSecret || '').length < 32) {
    throw new DomainError('account_not_configured', 503);
  }
}

export function isEmailVerified(account) {
  return Boolean(account?.emailVerifiedAt);
}

export function publicAccount(account) {
  return {
    id: account.id,
    name: account.name || '',
    email: account.email,
    emailVerified: isEmailVerified(account),
  };
}

function newEmailVerification(now) {
  const token = randomToken();
  return {
    token,
    record: {
      tokenHash: hashVerificationToken(token),
      expiresAt: new Date(now + EMAIL_CONFIRMATION_TTL_MS).toISOString(),
      lastSentAt: new Date(now).toISOString(),
      usedAt: null,
    },
  };
}

async function saveEmailVerificationIndex(store, account, record) {
  await store.putJson(emailVerificationPath(record.tokenHash), {
    accountId: account.id,
    email: account.email,
    expiresAt: record.expiresAt,
    usedAt: record.usedAt || null,
  });
}

export function accountSessionToken(account, config, now = Date.now()) {
  requireAccountSecret(config);
  return signToken({
    typ: 'customer',
    sub: account.id,
    email: account.email,
    sessionVersion: account.sessionVersion || 1,
    exp: now + ACCOUNT_SESSION_MS,
  }, config.tokenSecret);
}

export async function registerAccount({ store, config, name, email, password, language = '', now = Date.now() }) {
  requireAccountSecret(config);
  const input = validateAccountInput({ name, email, password }, { requireName: true });
  const path = accountPath(input.email);
  if (await store.getJson(path)) throw new DomainError('account_unavailable', 409);
  const verification = newEmailVerification(now);
  const account = {
    id: newId('cus'),
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    sessionVersion: 1,
    emailVerifiedAt: null,
    emailVerification: verification.record,
    welcomeEmailSentAt: null,
    // Idioma usado no cadastro (pt/en/es), para os e-mails da conta.
    language: ['pt', 'en', 'es'].includes(language) ? language : null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  try {
    await store.putJson(path, account, { allowOverwrite: false });
  } catch {
    throw new DomainError('account_unavailable', 409);
  }
  // Se o índice falhar, a conta continua existindo e o reenvio cria outro link.
  await saveEmailVerificationIndex(store, account, verification.record).catch(() => {});
  return {
    account,
    sessionToken: accountSessionToken(account, config, now),
    verificationToken: verification.token,
  };
}

export async function loginAccount({ store, config, email, password, now = Date.now() }) {
  requireAccountSecret(config);
  const input = validateAccountInput({ email, password });
  const account = await store.getJson(accountPath(input.email));
  if (!account?.passwordHash) {
    dummyPasswordHashPromise ||= hashPassword('senha-descartavel-para-tempo-constante');
    await verifyPassword(input.password, await dummyPasswordHashPromise);
    throw new DomainError('invalid_credentials', 401);
  }
  if (!(await verifyPassword(input.password, account.passwordHash))) {
    throw new DomainError('invalid_credentials', 401);
  }
  return { account, sessionToken: accountSessionToken(account, config, now) };
}

// Retorna null para conta inexistente, já confirmada ou reenvio recente.
// Quem chama responde sempre igual, sem revelar se o e-mail tem conta.
export async function issueEmailVerification({ store, email, now = Date.now() }) {
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return null;
  const path = accountPath(cleanEmail);
  const account = await store.getJson(path);
  if (!account?.id || isEmailVerified(account)) return null;
  const lastSentAt = Date.parse(account.emailVerification?.lastSentAt || '');
  if (Number.isFinite(lastSentAt) && now - lastSentAt < EMAIL_CONFIRMATION_RESEND_MS) return null;

  const previousHash = account.emailVerification?.tokenHash;
  const verification = newEmailVerification(now);
  account.emailVerification = verification.record;
  account.updatedAt = new Date(now).toISOString();
  await store.putJson(path, account);
  await saveEmailVerificationIndex(store, account, verification.record);
  if (previousHash && previousHash !== verification.record.tokenHash) {
    await store.putJson(emailVerificationPath(previousHash), {
      accountId: account.id,
      email: account.email,
      revokedAt: new Date(now).toISOString(),
    }).catch(() => {});
  }
  return { account, verificationToken: verification.token };
}

export async function confirmEmailVerification({ store, token, now = Date.now() }) {
  const cleanToken = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(cleanToken)) {
    throw new DomainError('confirmation_invalid', 400);
  }
  const tokenHash = hashVerificationToken(cleanToken);
  const index = await store.getJson(emailVerificationPath(tokenHash));
  if (!index?.email || !index?.accountId || index.revokedAt) {
    throw new DomainError('confirmation_invalid', 400);
  }
  const path = accountPath(index.email);
  const account = await store.getJson(path);
  const record = account?.emailVerification;
  if (!account || account.id !== index.accountId || !record?.tokenHash
      || !safeEqual(record.tokenHash, tokenHash)) {
    throw new DomainError('confirmation_invalid', 400);
  }
  if (isEmailVerified(account) || record.usedAt) {
    return { account, status: 'already_confirmed' };
  }
  const expiresAt = Date.parse(record.expiresAt || index.expiresAt || '');
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    throw new DomainError('confirmation_expired', 400);
  }
  account.emailVerifiedAt = new Date(now).toISOString();
  account.emailVerification = { ...record, usedAt: account.emailVerifiedAt };
  account.updatedAt = account.emailVerifiedAt;
  await store.putJson(path, account);
  await saveEmailVerificationIndex(store, account, account.emailVerification).catch(() => {});
  return { account, status: 'confirmed' };
}

// Recuperação de senha: link por e-mail, vale 1 hora, uso único, token só
// guardado com hash (mesmo desenho da confirmação de e-mail). Pedir de novo
// invalida o link anterior. Quem chama responde sempre igual, sem revelar
// se o e-mail tem conta.
export async function issuePasswordReset({ store, email, language = '', now = Date.now() }) {
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return null;
  const path = accountPath(cleanEmail);
  const account = await store.getJson(path);
  if (!account?.id) return null;
  const lastSentAt = Date.parse(account.passwordReset?.lastSentAt || '');
  if (Number.isFinite(lastSentAt) && now - lastSentAt < PASSWORD_RESET_RESEND_MS) return null;
  const previousHash = account.passwordReset?.tokenHash;
  const token = randomToken();
  const record = {
    tokenHash: hashVerificationToken(token),
    expiresAt: new Date(now + PASSWORD_RESET_TTL_MS).toISOString(),
    lastSentAt: new Date(now).toISOString(),
    usedAt: null,
  };
  account.passwordReset = record;
  if (['pt', 'en', 'es'].includes(language)) account.language = language;
  account.updatedAt = new Date(now).toISOString();
  await store.putJson(path, account);
  await store.putJson(passwordResetPath(record.tokenHash), {
    accountId: account.id, email: account.email, expiresAt: record.expiresAt, usedAt: null,
  });
  if (previousHash && previousHash !== record.tokenHash) {
    await store.putJson(passwordResetPath(previousHash), {
      accountId: account.id, email: account.email, revokedAt: new Date(now).toISOString(),
    }).catch(() => {});
  }
  return { account, resetToken: token };
}

export async function resetPassword({ store, config, token, password, now = Date.now() }) {
  requireAccountSecret(config);
  const cleanToken = String(token || '').trim();
  const cleanPassword = String(password || '');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(cleanToken)) {
    throw new DomainError('reset_invalid', 400);
  }
  if (cleanPassword.length < 8 || cleanPassword.length > 128) {
    throw new DomainError('invalid_account');
  }
  const tokenHash = hashVerificationToken(cleanToken);
  const index = await store.getJson(passwordResetPath(tokenHash));
  if (!index?.email || !index?.accountId || index.revokedAt) {
    throw new DomainError('reset_invalid', 400);
  }
  const path = accountPath(index.email);
  const account = await store.getJson(path);
  const record = account?.passwordReset;
  if (!account || account.id !== index.accountId || !record?.tokenHash
      || !safeEqual(record.tokenHash, tokenHash) || record.usedAt) {
    throw new DomainError('reset_invalid', 400);
  }
  const expiresAt = Date.parse(record.expiresAt || index.expiresAt || '');
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    throw new DomainError('reset_expired', 400);
  }
  account.passwordHash = await hashPassword(cleanPassword);
  // Trocar a senha derruba as sessões antigas em outros aparelhos.
  account.sessionVersion = (account.sessionVersion || 1) + 1;
  // O link chegou no e-mail dela: isso também confirma a posse do e-mail.
  if (!account.emailVerifiedAt) account.emailVerifiedAt = new Date(now).toISOString();
  account.passwordReset = { ...record, usedAt: new Date(now).toISOString() };
  account.updatedAt = new Date(now).toISOString();
  await store.putJson(path, account);
  await store.putJson(passwordResetPath(tokenHash), {
    accountId: account.id, email: account.email,
    expiresAt: record.expiresAt, usedAt: account.passwordReset.usedAt,
  }).catch(() => {});
  return { account, sessionToken: accountSessionToken(account, config, now) };
}

// Reivindica as boas-vindas antes de enviar para não duplicar em cliques
// simultâneos. Se o Brevo falhar, o handler limpa a reivindicação e um novo
// clique no mesmo link pode tentar de novo, sem reenviar após sucesso.
export async function claimWelcomeEmail({ store, account, now = Date.now() }) {
  if (!isEmailVerified(account) || account.welcomeEmailSentAt) return null;
  const path = accountPath(account.email);
  const current = await store.getJson(path);
  if (!current || current.id !== account.id || !isEmailVerified(current)
      || current.welcomeEmailSentAt) return null;
  const claimedAt = Date.parse(current.welcomeEmailClaimedAt || '');
  if (Number.isFinite(claimedAt) && now - claimedAt < 10 * 60_000) return null;
  current.welcomeEmailClaimedAt = new Date(now).toISOString();
  current.updatedAt = current.welcomeEmailClaimedAt;
  await store.putJson(path, current);
  return current;
}

export async function finishWelcomeEmail({ store, account, sent, now = Date.now() }) {
  const path = accountPath(account.email);
  const current = await store.getJson(path);
  if (!current || current.id !== account.id) return current;
  delete current.welcomeEmailClaimedAt;
  if (sent) current.welcomeEmailSentAt = new Date(now).toISOString();
  current.updatedAt = new Date(now).toISOString();
  await store.putJson(path, current);
  return current;
}

export async function getAccountFromSession({ store, config, sessionToken, now = Date.now() }) {
  requireAccountSecret(config);
  const payload = verifyToken(sessionToken, config.tokenSecret, now);
  if (!payload || payload.typ !== 'customer' || !payload.email || !payload.sub) return null;
  const account = await store.getJson(accountPath(payload.email));
  if (!account || account.id !== payload.sub) return null;
  if ((account.sessionVersion || 1) !== (payload.sessionVersion || 1)) return null;
  return account;
}

async function customerOrderIds(store, email) {
  const cleanEmail = normalizeEmail(email);
  const path = customerOrdersPath(cleanEmail);
  const index = await store.getJson(path);
  if (Array.isArray(index?.orderIds)) return index.orderIds;

  // Pedidos anteriores à coleção não têm índice. Na primeira consulta,
  // varre os pedidos uma vez e grava o índice deste e-mail.
  if (typeof store.listJsonPaths !== 'function') return [];
  const paths = await store.listJsonPaths('system/orders/');
  const orderIds = [];
  for (const orderFile of paths) {
    if (!orderFile.endsWith('.json')) continue;
    const order = await store.getJson(orderFile).catch(() => null);
    if (order?.id && orderOwnerEmail(order) === cleanEmail) {
      orderIds.push(order.id);
    }
  }
  await store.putJson(path, {
    email: cleanEmail,
    orderIds,
    updatedAt: new Date().toISOString(),
  });
  return orderIds;
}

// A dona adiciona um áudio à conta de uma cliente manualmente (presente,
// troca, encomenda paga por fora…), sem cobrança: cria um pedido já "pago"
// de R$ 0, marcado como adicionado por ela, e indexa para a coleção.
export async function grantProductToCustomer({ store, config, email, productId, gift = false, giftFrom = '', now = Date.now() }) {
  const cleanEmail = normalizeEmail(email);
  const account = cleanEmail ? await store.getJson(accountPath(cleanEmail)) : null;
  if (!account?.id || !account?.email) throw new DomainError('customer_not_found', 404);
  // Presente de outra pessoa: guarda quem presenteou para o e-mail/notinha.
  const cleanGiftFrom = String(giftFrom || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const isGift = Boolean(gift || cleanGiftFrom);
  if (isGift && cleanGiftFrom.length < 2) throw new DomainError('gift_from_required', 400);
  const catalog = await getCatalog(store, config);
  const product = catalog.products.find((p) => p.id === String(productId || ''));
  if (!product || product.kind !== 'ready') throw new DomainError('product_not_found', 404);
  if (!product.file?.pathname) throw new DomainError('product_file_missing', 409);
  // Não duplica: se ela já tem esse áudio na coleção, avisa e não cria nada.
  const existingIds = await customerOrderIds(store, account.email);
  for (const orderId of [...new Set(existingIds)]) {
    const existing = await store.getJson(orderPath(orderId)).catch(() => null);
    if (existing?.status === 'paid'
        && orderOwnerEmail(existing) === normalizeEmail(account.email)
        && existing.items?.some((item) => item.productId === product.id)) {
      throw new DomainError('already_owned', 409);
    }
  }
  const order = {
    id: newId('ord'),
    status: 'paid',
    customer: { name: account.name || '', email: account.email, whatsapp: null },
    items: [{
      productId: product.id, name: product.name, priceCents: 0,
      filePathname: product.file.pathname,
    }],
    totalCents: 0,
    currency: 'BRL',
    paymentMethod: 'manual',
    language: account.language || null,
    payment: { provider: 'manual', status: 'granted_by_admin' },
    grantedByAdmin: true,
    ...(isGift ? { gift: true, giftFrom: cleanGiftFrom } : {}),
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    paidAt: new Date(now).toISOString(),
  };
  await store.putJson(orderPath(order.id), order);
  await indexOrderForCustomer(store, order);
  return { order, product: { id: product.id, name: product.name } };
}

// A dona apaga uma cliente só do HISTÓRICO do Admin (ex.: conta de teste):
// marca a conta como oculta na lista. A conta, o acesso e os áudios da
// coleção da pessoa continuam intactos, e dá para desfazer.
export async function setCustomerAdminHidden({ store, email, hidden = true, now = Date.now() }) {
  const cleanEmail = normalizeEmail(email);
  const account = cleanEmail ? await store.getJson(accountPath(cleanEmail)) : null;
  if (!account?.id || !account?.email) throw new DomainError('customer_not_found', 404);
  account.adminHiddenAt = hidden ? new Date(now).toISOString() : null;
  account.updatedAt = new Date(now).toISOString();
  await store.putJson(accountPath(account.email), account);
  return { email: account.email, name: account.name || null, hidden: Boolean(hidden) };
}

export async function listCustomerCollection({ store, account }) {
  if (!isEmailVerified(account)) return [];
  const orderIds = await customerOrderIds(store, account.email);
  const orders = [];
  for (const orderId of [...new Set(orderIds)]) {
    const order = await store.getJson(orderPath(orderId)).catch(() => null);
    if (!order || order.status !== 'paid') continue;
    if (orderOwnerEmail(order) !== normalizeEmail(account.email)) continue;
    orders.push(order);
  }
  orders.sort((a, b) => Date.parse(b.paidAt || b.createdAt) - Date.parse(a.paidAt || a.createdAt));
  // Descrição, benefícios, como ouvir e capa vêm do catálogo atual. Só leitura:
  // se o produto saiu do catálogo, a compra continua na coleção, só sem detalhes.
  const catalog = await store.getJson(CATALOG_PATH).catch(() => null);
  const byId = new Map((Array.isArray(catalog?.products) ? catalog.products : []).map((p) => [p.id, p]));
  return orders.flatMap((order) => order.items.map((item) => {
    const product = byId.get(item.productId);
    return {
      orderId: order.id,
      productId: item.productId,
      name: item.name,
      priceCents: item.priceCents,
      paidAt: order.paidAt || order.createdAt,
      description: sanitizeRichText(product?.description),
      benefits: normalizeBenefits(product?.benefits),
      usage: sanitizeRichText(product?.usage),
      coverUrl: product?.cover?.pathname
        ? `/api/account?action=cover&productId=${encodeURIComponent(item.productId)}`
        : null,
    };
  }));
}

// Capa de um produto, para a rota da coleção. Devolve null se não houver.
export async function openProductCover({ store, productId }) {
  const catalog = await store.getJson(CATALOG_PATH);
  const product = catalog?.products?.find((p) => p.id === String(productId || ''));
  const cover = product?.cover;
  if (!cover?.pathname || !isCoverPathname(cover.pathname)) return null;
  const opened = await store.openDownload(cover.pathname, { expiresAtMs: Date.now() + 60_000 });
  if (!opened?.stream || ![200, 206].includes(opened.statusCode || 200)) return null;
  const contentType = ALLOWED_COVER_TYPES.has(opened.contentType) ? opened.contentType : cover.contentType;
  return { ...opened, contentType, pathname: cover.pathname };
}

// Capa de um áudio à venda, para a tela de pagamento (antes de comprar).
// Só entrega capa de produto pronto e ativo; nunca expõe o caminho do arquivo.
export async function openPublicProductCover({ store, productId }) {
  const catalog = await store.getJson(CATALOG_PATH);
  const product = catalog?.products?.find((p) => p.id === String(productId || ''));
  if (!product || product.kind !== 'ready' || !product.active) return null;
  return openProductCover({ store, productId });
}

async function ownedCollectionItem({ store, account, orderId, productId }) {
  if (!isEmailVerified(account)) throw new DomainError('email_not_verified', 403);
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(String(orderId || ''))) {
    throw new DomainError('collection_item_not_found', 404);
  }
  const order = await store.getJson(orderPath(orderId));
  if (!order || orderOwnerEmail(order) !== normalizeEmail(account.email)) {
    throw new DomainError('collection_item_not_found', 404);
  }
  if (order.status !== 'paid') throw new DomainError('order_not_paid', 403);
  const found = order.items?.find((candidate) => candidate.productId === productId);
  if (!found?.filePathname) throw new DomainError('collection_item_not_found', 404);
  const item = { ...found, filePathname: await resolveItemFilePathname(store, found) };
  return { order, item };
}

export async function createCollectionDownload({ store, config, account, orderId, productId, now = Date.now() }) {
  const { item } = await ownedCollectionItem({ store, account, orderId, productId });
  // Cliente logada e dona da compra baixa sempre: sem grant, prazo ou limite.
  // O token curto só aponta para a rota do próprio site; na entrega, a conta
  // logada é conferida de novo. Assim o iPhone recebe anexo, não reprodutor.
  const token = signToken({
    typ: 'collection-download',
    sub: account.id,
    orderId,
    productId,
    exp: now + config.signedUrlTtlMs,
  }, config.tokenSecret);
  return {
    url: `/api/download?token=${encodeURIComponent(token)}`,
    name: item.name,
    filename: downloadFilename(item.name, item.filePathname),
  };
}

export async function authorizeCollectionDownload({
  store, config, token, account, now = Date.now(),
}) {
  const payload = verifyToken(token, config.tokenSecret, now);
  if (!payload || payload.typ !== 'collection-download' || !account || payload.sub !== account.id) {
    throw new DomainError('invalid_download_token', 403);
  }
  const { order, item } = await ownedCollectionItem({
    store, account, orderId: payload.orderId, productId: payload.productId,
  });
  return {
    kind: 'collection',
    order,
    item,
    filePathname: item.filePathname,
    filename: downloadFilename(item.name, item.filePathname),
    resumed: true,
  };
}

const EXTENSION_TYPES = {
  mp4: ['video/mp4'],
  mov: ['video/quicktime'],
  mp3: ['audio/mpeg'],
  m4a: ['audio/mp4', 'audio/x-m4a'],
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave'],
};

function validateCoverInput(input) {
  if (input === undefined || input === null) return null;
  const pathname = String(input.pathname || '');
  const contentType = String(input.contentType || '');
  const sizeBytes = Number(input.sizeBytes || 0);
  if (!/^products\/covers\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pathname) || pathname.includes('..')) {
    throw new DomainError('invalid_cover_path');
  }
  const extension = pathname.split('.').pop()?.toLowerCase();
  if (!ALLOWED_COVER_TYPES.has(contentType) || !COVER_EXTENSION_TYPES[extension]?.includes(contentType)) {
    throw new DomainError('invalid_cover_type');
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_COVER_BYTES) {
    throw new DomainError('invalid_cover_size');
  }
  return { pathname, contentType, sizeBytes };
}

export function validateProductInput(input, config, existingFile = null) {
  const name = String(input?.name || '').trim();
  const priceCents = Number(input?.priceCents) || 0;
  // Editar sem escolher arquivo novo mantém o arquivo que já está no produto.
  const fileInput = input?.file?.pathname ? input.file : existingFile;
  const pathname = String(fileInput?.pathname || '');
  const contentType = String(fileInput?.contentType || '');
  const sizeBytes = Number(fileInput?.sizeBytes || 0);
  if (name.length < 2 || name.length > 200) throw new DomainError('invalid_name');
  // Rascunho (active=false): pode salvar incompleto, sem preço e sem
  // arquivo, e fica oculto da vitrine. Publicar exige preço e arquivo.
  const rascunho = input?.active === false;
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 1_000_000
      || (!rascunho && priceCents <= 0)) {
    throw new DomainError('invalid_price');
  }
  const semArquivo = !pathname;
  if (semArquivo && !rascunho) throw new DomainError('product_file_missing', 409);
  if (!semArquivo) {
    if (!/^products\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(pathname)
        || pathname.includes('..') || pathname.includes('//')) {
      throw new DomainError('invalid_file_path');
    }
    const extension = pathname.split('.').pop()?.toLowerCase();
    if (!ALLOWED_FILE_TYPES.has(contentType) || !EXTENSION_TYPES[extension]?.includes(contentType)) {
      throw new DomainError('invalid_file_type');
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > config.maxFileBytes) {
      throw new DomainError('invalid_file_size');
    }
  }
  const cover = validateCoverInput(input?.cover);
  // Minutagem e tipo/formato que ela coloca no admin (ex.: 5min54 · MP4).
  // Texto curto e limpo; vazio = não mostra nada no anúncio.
  const cleanLabel = (v, max) => String(v ?? '').replace(/[<>"']/g, '').trim().slice(0, max);
  const category = String(input?.category ?? '').trim();
  if (category && !PRODUCT_CATEGORIES.includes(category)) {
    throw new DomainError('invalid_category');
  }
  return {
    name,
    category,
    duration: cleanLabel(input?.duration, 30),
    format: cleanLabel(input?.format, 20),
    ...(cover ? { cover } : {}),
    description: sanitizeRichText(input?.description).slice(0, 4000),
    benefits: normalizeBenefits(input?.benefits),
    usage: sanitizeRichText(input?.usage).slice(0, 6000),
    priceCents,
    // Áudio novo nasce disponível na loja, salvo se ela desmarcar de propósito.
    active: input?.active === undefined ? true : Boolean(input.active),
    file: semArquivo ? null : { pathname, contentType, sizeBytes },
  };
}

export async function upsertProduct({ store, config, input, now = Date.now() }) {
  const catalog = await getCatalog(store, config);
  const id = input?.id ? String(input.id) : newId('prod');
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) throw new DomainError('invalid_product_id');
  const existing = catalog.products.find((p) => p.id === id);
  if (existing && existing.kind !== 'ready') throw new DomainError('custom_product_not_allowed', 409);
  // Editar é editar: se o admin mandou "update" e o produto não existe,
  // erro claro em vez de criar um produto novo/duplicado em silêncio.
  if (input?.action === 'update' && !existing) throw new DomainError('product_not_found', 404);
  // Cadastrar com ID que já existe também não sobrescreve nem duplica:
  // para mexer num áudio que já está na loja, o caminho é o botão Editar.
  if (input?.action === 'create' && existing) throw new DomainError('product_already_exists', 409);
  // Cadastrar com o mesmo nome de um áudio que já está na loja também não
  // duplica (foi assim que o Banho de Vênus entrou duas vezes). Editar um
  // dos existentes continua liberado, para ela arrumar sem travar.
  if (input?.action === 'create') {
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const nomeNovo = norm(input?.name);
    if (nomeNovo && catalog.products.some((p) => p.kind === 'ready' && norm(p.name) === nomeNovo)) {
      throw new DomainError('product_name_exists', 409);
    }
  }
  const clean = validateProductInput(input, config, existing?.file || null);
  const trocouArquivo = clean.file?.pathname !== existing?.file?.pathname;
  if (trocouArquivo && typeof store.headFile === 'function') {
    const head = await store.headFile(clean.file.pathname);
    if (!head) throw new DomainError('product_file_not_found', 409);
    if (head.sizeBytes > config.maxFileBytes) throw new DomainError('invalid_file_size');
    clean.file.sizeBytes = head.sizeBytes;
    if (head.contentType && ALLOWED_FILE_TYPES.has(head.contentType)) {
      clean.file.contentType = head.contentType;
    }
  }
  if (clean.cover && typeof store.headFile === 'function') {
    const coverHead = await store.headFile(clean.cover.pathname);
    if (!coverHead) throw new DomainError('product_cover_not_found', 409);
    if (coverHead.sizeBytes > MAX_COVER_BYTES) throw new DomainError('invalid_cover_size');
    clean.cover.sizeBytes = coverHead.sizeBytes;
  }
  // Salvar de novo sem escolher outra capa mantém a capa que já existe.
  if (!clean.cover && existing?.cover) clean.cover = existing.cover;
  // Editar sem mandar minutagem/tipo preserva os que já estavam no produto.
  if (input?.duration === undefined && existing?.duration) clean.duration = existing.duration;
  if (input?.format === undefined && existing?.format) clean.format = existing.format;
  // Editar sem mandar a categoria preserva a que já estava no produto.
  if (input?.category === undefined && existing?.category) clean.category = existing.category;
  // Editar sem mexer no ativo preserva o estado atual (não reativa sozinho).
  if (input?.active === undefined && existing) clean.active = Boolean(existing.active);
  const product = {
    id, kind: 'ready', ...clean,
    createdAt: existing?.createdAt || new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  catalog.products = existing
    ? catalog.products.map((p) => (p.id === id ? product : p))
    : [...catalog.products, product];
  catalog.version = (catalog.version || 1) + 1;
  await store.putJson(CATALOG_PATH, catalog);
  return product;
}

// Resumo seguro para o admin: nunca devolve caminho do arquivo/capa.
function adminProductSummary(p) {
  return {
    id: p.id, name: p.name, priceCents: p.priceCents,
    active: Boolean(p.active), cover: Boolean(p.cover?.pathname),
    category: PRODUCT_CATEGORIES.includes(p.category) ? p.category : '',
  };
}

async function findReadyProduct(store, config, id) {
  const catalog = await getCatalog(store, config);
  const product = catalog.products.find((p) => p.id === String(id || ''));
  if (!product) throw new DomainError('product_not_found', 404);
  if (product.kind !== 'ready') throw new DomainError('custom_product_not_allowed', 409);
  return { catalog, product };
}

// Indisponibilizar/reativar sem reenviar arquivo: só muda o active no catálogo.
// Quem já comprou continua baixando pela coleção (o pedido guarda o arquivo).
export async function setProductActive({ store, config, id, active, now = Date.now() }) {
  const { catalog, product } = await findReadyProduct(store, config, id);
  // Publicar um rascunho exige o cadastro completo: preço e arquivo.
  if (active && (!Number.isInteger(product.priceCents) || product.priceCents <= 0)) {
    throw new DomainError('draft_missing_price', 409);
  }
  if (active && !product.file?.pathname) {
    throw new DomainError('draft_missing_file', 409);
  }
  product.active = Boolean(active);
  product.updatedAt = new Date(now).toISOString();
  catalog.version = (catalog.version || 1) + 1;
  await store.putJson(CATALOG_PATH, catalog);
  return adminProductSummary(product);
}

// Quantas compras pagas usam este áudio (pelo produto ou pelo mesmo arquivo).
// Só a quantidade sai daqui: nenhum dado de cliente.
async function countPaidPurchases(store, product) {
  if (typeof store.listJsonPaths !== 'function') {
    throw new DomainError('delete_check_failed', 502);
  }
  const paths = await store.listJsonPaths('system/orders/');
  let count = 0;
  for (const path of paths) {
    if (!path.endsWith('.json')) continue;
    const order = await store.getJson(path).catch(() => null);
    if (!order || order.status !== 'paid' || !Array.isArray(order.items)) continue;
    const usa = order.items.some((item) => item?.productId === product.id
      || (product.file?.pathname && item?.filePathname === product.file.pathname));
    if (usa) count += 1;
  }
  return count;
}

// Excluir, como a Pretty pediu, é excluir DE VEZ: cadastro + arquivo + capa
// apagados do Blob, liberando o espaço. Só tirar da loja sem apagar é o
// Indisponibilizar. Se houver compra paga, exige confirmação reforçada,
// porque quem comprou perde o áudio da coleção/download.
export async function deleteProduct({ store, config, id, confirmPurchases = false }) {
  const { catalog, product } = await findReadyProduct(store, config, id);
  const paidPurchases = await countPaidPurchases(store, product);
  if (paidPurchases > 0 && !confirmPurchases) {
    throw new DomainError('product_has_purchases', 409, { paidPurchases });
  }
  if (typeof store.deleteFiles !== 'function') {
    throw new DomainError('blob_delete_failed', 502);
  }
  // Não apagar arquivo/capa que outro áudio do catálogo ainda usa.
  const outros = catalog.products.filter((p) => p.id !== product.id);
  const emUso = new Set(outros.flatMap((p) => [p.file?.pathname, p.cover?.pathname]).filter(Boolean));
  const candidatos = [product.file?.pathname, product.cover?.pathname].filter(Boolean);
  const paraApagar = [...new Set(candidatos.filter((path) => !emUso.has(path)))];
  const keptSharedFiles = candidatos.filter((path) => emUso.has(path)).length;
  // Blob primeiro: se falhar, o cadastro fica e nada finge que apagou.
  // Repetir é seguro: apagar pathname que já não existe não dá erro.
  try {
    await store.deleteFiles(paraApagar);
  } catch {
    throw new DomainError('blob_delete_failed', 502);
  }
  catalog.products = catalog.products.filter((p) => p.id !== product.id);
  catalog.version = (catalog.version || 1) + 1;
  await store.putJson(CATALOG_PATH, catalog);
  return {
    ...adminProductSummary(product),
    deletedFromBlob: true,
    deletedFiles: paraApagar.length,
    keptSharedFiles,
    paidPurchases,
  };
}

// Inventário do Blob: UMA listagem só. Regra da Pretty: tudo que não está
// na loja não está em uso. Em uso = arquivo/capa dos produtos do catálogo
// (os áudios da loja, incluindo rascunho/indisponibilizado cadastrado).
// Pedido antigo NÃO segura arquivo: quem comprou baixa o arquivo atual do
// produto (resolveItemFilePathname), então o antigo é lixo de verdade.
// system/ (clientes, pedidos, dados) nunca entra no lixo.
export async function blobInventory(store, config) {
  if (typeof store.listAllFiles !== 'function') throw new DomainError('blob_list_failed', 502);
  const files = await store.listAllFiles();
  const catalog = await getCatalog(store, config);
  const emUso = new Map();
  for (const p of catalog.products || []) {
    if (p.file?.pathname) emUso.set(p.file.pathname, `produto:${p.id}`);
    if (p.cover?.pathname) emUso.set(p.cover.pathname, `capa:${p.id}`);
  }
  const itens = files.map((f) => {
    const uso = emUso.get(f.pathname) || null;
    const sistema = f.pathname.startsWith('system/');
    return {
      pathname: f.pathname, sizeBytes: f.sizeBytes || 0, uploadedAt: f.uploadedAt || null,
      categoria: sistema ? 'dados-da-loja' : uso ? (uso.startsWith('capa:') ? 'capa-em-uso' : 'arquivo-em-uso')
        : f.pathname.startsWith('products/covers/') ? 'capa-orfa'
        : f.pathname.startsWith('products/') ? 'arquivo-orfao' : 'outro',
      uso, orfao: !sistema && !uso && f.pathname.startsWith('products/'),
    };
  }).sort((a, b) => b.sizeBytes - a.sizeBytes);
  const soma = (lista) => lista.reduce((t, i) => t + i.sizeBytes, 0);
  return {
    totalBytes: soma(itens), totalArquivos: itens.length,
    orfaosBytes: soma(itens.filter((i) => i.orfao)),
    orfaos: itens.filter((i) => i.orfao),
    emUso: itens.filter((i) => i.uso),
    dadosBytes: soma(itens.filter((i) => i.categoria === 'dados-da-loja')),
    outros: itens.filter((i) => i.categoria === 'outro'),
  };
}

// Apaga SOMENTE órfãos recalculados na hora (uma listagem, sem retry).
export async function cleanupBlobOrphans(store, config) {
  const inventario = await blobInventory(store, config);
  const caminhos = inventario.orfaos.map((i) => i.pathname);
  if (caminhos.length) await store.deleteFiles(caminhos);
  return { apagados: inventario.orfaos, liberadoBytes: inventario.orfaosBytes, totalAntesBytes: inventario.totalBytes };
}
