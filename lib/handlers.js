import { Readable } from 'node:stream';
import {
  DomainError, applyStripeChargeStatus, applyStripeDisputeStatus,
  authorizeCollectionDownload, authorizeGrantDownload,
  claimWelcomeEmail, commitGrantDownload, configFromEnv,
  confirmEmailVerification, contentDispositionAttachment, createCheckout,
  createCollectionDownload, createDownloadLinks, finishWelcomeEmail,
  getAccountFromSession, getCatalog, getOrderForCustomer, grantProductToCustomer, isEmailVerified,
  issueEmailVerification, issuePasswordReset, listCustomerCollection, listPublicProducts,
  loginAccount, normalizeEmail, openProductCover, openPublicProductCover, orderAccessToken, publicAccount, publicOrder,
  deleteProduct, refreshOrderFromProvider, registerAccount, resetPassword,
  isTestSiteEnv, setCustomerAdminHidden, setProductActive, upsertProduct,
  deleteCoupon, getCoupons, listCouponsWithUses, normalizeCouponCode, previewCoupon, setCouponActive, upsertCoupon, subscribeNewsletter, blobInventory, cleanupBlobOrphans,
} from './domain.js';
import { safeEqual, verifyToken } from './crypto.js';
import { contentTypeForPathname } from './store.js';
import { createStore } from './store.js';
import { createPaymentAdapter } from './mercado-pago.js';
import { createStripeAdapter } from './stripe.js';
import { createEmailAdapter } from './email.js';
import {
  adminClearCookieHeader, adminCookieHeader, adminLoginWithStore, issueAdminPasswordReset, issueAdminSession,
  requireAdmin, resetAdminPassword, verifyAdminPassword,
} from './admin.js';
import { handleError, methodGuard, readJson, readRawBody, sendJson } from './http.js';
import { clientKey, rateLimit } from './rate-limit.js';
import { gerarNotaEncomenda, listarNotasEncomenda, excluirNotaEncomenda } from './nota-encomenda.js';

export function createContext(env = process.env) {
  return {
    env,
    config: configFromEnv(env),
    store: createStore(env),
    payment: createPaymentAdapter(env),
    stripe: createStripeAdapter(env),
    email: createEmailAdapter(env),
  };
}

let cachedContext;
export function context() {
  if (!cachedContext) cachedContext = createContext();
  return cachedContext;
}

const CUSTOMER_COOKIE = 'pp_customer';
let customersCache = null; // aba Clientes, 30s (ver action=customers)
let blobCache = null; // inventário do Blob, 30s

function cookieValue(req, name) {
  const cookie = req.headers?.cookie || req.headers?.Cookie || '';
  const match = cookie.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!match) return '';
  try { return decodeURIComponent(match.slice(name.length + 1)); } catch { return ''; }
}

function customerCookieHeader(token, ctx, { clear = false } = {}) {
  const secure = ctx.env.NODE_ENV !== 'development';
  return [
    `${CUSTOMER_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/', 'HttpOnly', 'SameSite=Lax',
    `Max-Age=${clear ? 0 : 30 * 24 * 3600}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

function assertSameOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return;
  let originHost = '';
  try { originHost = new URL(origin).host; } catch { throw new DomainError('invalid_origin', 403); }
  if (originHost !== req.headers?.host) throw new DomainError('invalid_origin', 403);
}

async function optionalAccount(ctx, req) {
  try {
    return await getAccountFromSession({
      store: ctx.store, config: ctx.config,
      sessionToken: cookieValue(req, CUSTOMER_COOKIE),
    });
  } catch {
    return null;
  }
}

async function requireAccount(ctx, req) {
  const account = await optionalAccount(ctx, req);
  if (!account) throw new DomainError('account_unauthorized', 401);
  return account;
}

function publicBaseUrl(ctx, req) {
  const configured = String(ctx.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  if (configured && !isTestSiteEnv(ctx.env)) return configured;
  const proto = req.headers?.['x-forwarded-proto'] || 'https';
  const host = req.headers?.host || 'prettypoison.vercel.app';
  return `${proto}://${host}`;
}

function orderUrl(ctx, req, orderId, accessToken, extra = '') {
  return `${publicBaseUrl(ctx, req)}/checkout.html?order=${encodeURIComponent(orderId)}&token=${encodeURIComponent(accessToken)}${extra}`;
}

function logEmailFailure(kind, result) {
  const code = result?.reason || 'email_not_sent';
  console.error(kind, result?.status ? `${code}_${result.status}` : code);
}

async function sendConfirmationEmail(ctx, req, account, verificationToken) {
  if (!verificationToken || ctx.email.enabled === false) return false;
  try {
    const result = await ctx.email.sendAccountConfirmation({
      account,
      confirmationUrl: `${publicBaseUrl(ctx, req)}/colecao.html?confirm=${encodeURIComponent(verificationToken)}`,
    });
    if (result?.sent) return true;
    logEmailFailure('confirmation_email_failed', result);
  } catch (error) {
    console.error('confirmation_email_failed', error?.code || error?.name || 'unknown');
  }
  return false;
}

async function maybeSendWelcomeEmail(ctx, req, account) {
  if (ctx.email.enabled === false) return false;
  const claimed = await claimWelcomeEmail({ store: ctx.store, account }).catch(() => null);
  if (!claimed) return false;
  let sent = false;
  try {
    const result = await ctx.email.sendWelcome({
      account: claimed,
      collectionUrl: `${publicBaseUrl(ctx, req)}/colecao.html`,
    });
    sent = Boolean(result?.sent);
    if (!sent) logEmailFailure('welcome_email_failed', result);
  } catch (error) {
    console.error('welcome_email_failed', error?.code || error?.name || 'unknown');
  }
  await finishWelcomeEmail({ store: ctx.store, account: claimed, sent }).catch(() => {});
  return sent;
}

async function notifyOwner(ctx, kind, sendFn) {
  if (ctx.email.enabled === false) return;
  try {
    const result = await sendFn();
    if (result && result.sent === false) logEmailFailure(kind, result);
  } catch (error) {
    console.error(kind, error?.code || error?.name || 'unknown');
  }
}


// E-mail "Pague com Pix" para a cliente logo que o Pix é gerado. Falha de
// e-mail nunca bloqueia a compra: o código continua na tela da loja e a
// liberação automática segue pelo webhook. A marca pixEmailSentAt no
// pedido evita duplicar quando o checkout é repetido (idempotência).
async function maybeEmailPixCreated(ctx, req, order, accessToken, reused) {
  // Pedido reutilizado também pode tentar de novo se a primeira tentativa
  // falhou: pixEmailSentAt, gravado antes do envio e mantido no sucesso,
  // continua impedindo duplicidade.
  if (order?.status !== 'pending') return;
  if (order?.paymentMethod !== 'pix' && order?.payment?.provider !== 'mercado_pago') return;
  if (!order?.payment?.qrCode) return;
  if (ctx.email?.enabled === false || typeof ctx.email?.sendPixCreated !== 'function') return;
  let claimed = false;
  try {
    const stored = await ctx.store.getJson(`system/orders/${order.id}.json`);
    if (!stored || stored.status !== 'pending' || stored.pixEmailSentAt) return;
    stored.pixEmailSentAt = new Date().toISOString();
    await ctx.store.putJson(`system/orders/${order.id}.json`, stored);
    claimed = true;
    const result = await ctx.email.sendPixCreated({
      order: stored,
      checkoutUrl: orderUrl(ctx, req, order.id, accessToken),
    });
    if (result && result.sent === false) {
      const error = new Error('email_not_sent');
      error.code = result.reason || 'email_not_sent';
      if (result.status) error.code = `${error.code}_${result.status}`;
      if (result.providerCode) error.code = `${error.code}_${result.providerCode}`;
      throw error;
    }
  } catch (error) {
    console.error('pix_email_failed', error?.code || error?.name || 'unknown');
    if (claimed) {
      const current = await ctx.store.getJson(`system/orders/${order.id}.json`).catch(() => null);
      if (current) {
        delete current.pixEmailSentAt;
        await ctx.store.putJson(`system/orders/${order.id}.json`, current).catch(() => {});
      }
    }
  }
}

async function maybeEmailPaid(ctx, req, beforeStatus, order, accessToken) {
  if (beforeStatus === 'paid' || order.status !== 'paid') return;
  if (ctx.email.enabled === false) return;
  // Reivindica cada envio no pedido para reduzir duplicidade webhook x polling.
  const stored = await ctx.store.getJson(`system/orders/${order.id}.json`);
  if (!stored || stored.status !== 'paid') return;
  const isGift = Boolean(stored.giftRecipient?.email);
  const claimCustomer = !stored.emailSentAt;
  const claimBuyer = isGift && !stored.buyerEmailSentAt;
  const claimOwner = !stored.ownerEmailSentAt;
  if (!claimCustomer && !claimBuyer && !claimOwner) return;
  if (claimCustomer) stored.emailSentAt = new Date().toISOString();
  if (claimBuyer) stored.buyerEmailSentAt = new Date().toISOString();
  if (claimOwner) stored.ownerEmailSentAt = new Date().toISOString();
  await ctx.store.putJson(`system/orders/${order.id}.json`, stored);
  if (claimOwner) {
    await notifyOwner(ctx, 'owner_order_email_failed',
      () => ctx.email.sendOwnerOrderPaid({ order: stored }));
  }
  if (!claimCustomer && !claimBuyer) return;
  // No webhook não há token da cliente: o servidor gera um novo token de
  // recuperação do pedido (mesma validade de 30 dias) só para o e-mail.
  const token = accessToken || orderAccessToken(order.id, ctx.config);
  // Presente: presenteada recebe liberação+notinha; quem pagou, confirmação.
  if (claimBuyer) {
    try {
      const buyerResult = await ctx.email.sendOrderPaid({
        order: stored, audience: 'buyer',
        downloadUrl: orderUrl(ctx, req, order.id, token),
        collectionUrl: `${publicBaseUrl(ctx, req)}/colecao.html`,
      });
      if (buyerResult && buyerResult.sent === false) throw Object.assign(new Error('email_not_sent'), { code: buyerResult.reason || 'email_not_sent' });
    } catch (error) {
      console.error('gift_buyer_email_failed', error?.code || error?.name || 'unknown');
      const current = await ctx.store.getJson(`system/orders/${order.id}.json`).catch(() => null);
      if (current) { delete current.buyerEmailSentAt; await ctx.store.putJson(`system/orders/${order.id}.json`, current).catch(() => {}); }
    }
  }
  if (!claimCustomer) return;
  try {
    const result = await ctx.email.sendOrderPaid({
      order: stored,
      audience: isGift ? 'recipient' : 'buyer',
      // Presenteada: token proprio dela (so ela baixa) + tela de presente recebido.
      downloadUrl: isGift
        ? orderUrl(ctx, req, order.id, orderAccessToken(order.id, ctx.config, Date.now(), { giftRecipient: true }), '&presente=recebido')
        : orderUrl(ctx, req, order.id, token),
      collectionUrl: `${publicBaseUrl(ctx, req)}/colecao.html`,
      coverUrl: isGift && stored.items?.[0]?.productId
        ? `${publicBaseUrl(ctx, req)}/capa/${encodeURIComponent(stored.items[0].productId)}.png`
        : undefined,
    });
    if (result && result.sent === false) {
      const error = new Error('email_not_sent');
      error.code = result.reason || 'email_not_sent';
      if (result.status) error.code = `${error.code}_${result.status}`;
      if (result.providerCode) error.code = `${error.code}_${result.providerCode}`;
      throw error;
    }
  } catch (error) {
    console.error('email_delivery_failed', error?.code || error?.name || 'unknown');
    const current = await ctx.store.getJson(`system/orders/${order.id}.json`).catch(() => null);
    if (current) {
      delete current.emailSentAt;
      await ctx.store.putJson(`system/orders/${order.id}.json`, current).catch(() => {});
    }
  }
}

export async function productsHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET'])) return;
    sendJson(res, 200, {
      products: await listPublicProducts(ctx.store, ctx.config),
      stripeEnabled: Boolean(ctx.stripe?.configured),
    });
  } catch (error) { handleError(res, error); }
}

// Inscrição nas novidades: guarda nome+e-mail na loja (para a aba Novidades
// do Admin) em paralelo ao formulário da Brevo, que continua como está.
// Responde só { ok: true }, sem devolver dados de ninguém.
export async function newsletterHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    if (!rateLimit(clientKey(req, 'newsletter'), { limit: 10, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req, 4 * 1024);
    const email = normalizeEmail(body.email);
    if (email && !rateLimit(`newsletter-email:${email}`, { limit: 5, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    await subscribeNewsletter({ store: ctx.store, input: body });
    sendJson(res, 201, { ok: true });
  } catch (error) { handleError(res, error); }
}

export async function checkoutHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    if (!rateLimit(clientKey(req, 'checkout'), { limit: 20, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    if (body?.action === 'preview-coupon') {
      // Conferência do cupom na sacola/comprar: subtotal vem do catálogo
      // do servidor, nunca do navegador.
      const catalog = await getCatalog(ctx.store, ctx.config);
      const byId = new Map(catalog.products.map((prod) => [prod.id, prod]));
      const ids = [...new Set((Array.isArray(body.itemIds) ? body.itemIds : []).map(String))];
      const subtotalCents = ids.reduce((sum, id) => {
        const prod = byId.get(id);
        return prod && prod.kind === 'ready' && prod.active && Number.isInteger(prod.priceCents)
          ? sum + prod.priceCents : sum;
      }, 0);
      const preview = await previewCoupon({
        store: ctx.store, code: body.couponCode, subtotalCents,
      });
      return sendJson(res, 200, { coupon: preview });
    }
    const account = await optionalAccount(ctx, req);
    const customer = account && isEmailVerified(account)
      ? { ...body.customer, name: body.customer?.name || account.name, email: account.email }
      : body.customer;
    const { order, accessToken, reused } = await createCheckout({
      store: ctx.store, payment: ctx.payment, stripe: ctx.stripe,
      config: ctx.config,
      customer, itemIds: body.itemIds,
      paymentMethod: body.paymentMethod === 'stripe' ? 'stripe' : 'pix',
      language: body.language,
      couponCode: body.couponCode,
      gift: body.gift || null,
      publicBaseUrl: publicBaseUrl(ctx, req),
      idempotencyKey: req.headers?.['idempotency-key'] || body.idempotencyKey,
    });
    await maybeEmailPixCreated(ctx, req, order, accessToken, reused);
    sendJson(res, 201, { order: publicOrder(order), accessToken });
  } catch (error) { handleError(res, error); }
}

export async function orderHandler(req, res, ctx = context(), orderId) {
  try {
    if (!methodGuard(req, res, ['GET', 'POST'])) return;
    const url = new URL(req.url, 'https://local.invalid');
    const body = req.method === 'POST' ? await readJson(req) : {};
    const accessToken = body.accessToken || url.searchParams.get('token') || '';
    const before = await getOrderForCustomer({
      store: ctx.store, config: ctx.config, orderId, accessToken,
    });
    let order = before;
    if (req.method === 'POST') {
      order = await refreshOrderFromProvider({
        store: ctx.store, payment: ctx.payment, stripe: ctx.stripe, orderId,
      });
      await maybeEmailPaid(ctx, req, before.status, order, accessToken);
    }
    sendJson(res, 200, { order: publicOrder(order) });
  } catch (error) { handleError(res, error); }
}

export async function downloadsHandler(req, res, ctx = context(), orderId) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
    const links = await createDownloadLinks({
      store: ctx.store, config: ctx.config, orderId, accessToken: body.accessToken,
    });
    sendJson(res, 200, {
      downloads: links.map((l) => ({
        productId: l.productId, name: l.name,
        url: `/api/download?token=${encodeURIComponent(l.token)}`,
        expiresAt: l.expiresAt, maxDownloads: l.maxDownloads, remainingDownloads: l.remainingDownloads,
      })),
    });
  } catch (error) { handleError(res, error); }
}

function setDownloadHeaders(res, { filename, filePathname, opened = {}, head = null }) {
  const contentType = opened.contentType || head?.contentType || contentTypeForPathname(filePathname);
  res.setHeader('content-disposition', contentDispositionAttachment(filename));
  res.setHeader('content-type', contentType);
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('accept-ranges', 'bytes');
  const length = opened.contentLength ?? head?.sizeBytes;
  if (Number.isFinite(length)) res.setHeader('content-length', String(length));
  if (opened.contentRange) res.setHeader('content-range', opened.contentRange);
  if (opened.etag) res.setHeader('etag', opened.etag);
}

async function pipeDownload(req, res, stream) {
  if (!stream) return res.end();
  const nodeStream = typeof stream.pipe === 'function'
    ? stream
    : Readable.fromWeb(stream);
  await new Promise((resolve, reject) => {
    let settled = false;
    const done = (error) => {
      if (settled) return;
      settled = true;
      if (error && !res.destroyed) reject(error);
      else resolve();
    };
    req.once?.('aborted', () => nodeStream.destroy());
    res.once?.('close', () => {
      if (!res.writableEnded) nodeStream.destroy();
      done();
    });
    nodeStream.once('error', done);
    res.once?.('finish', () => done());
    nodeStream.pipe(res);
  });
}

export async function downloadHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET', 'HEAD'])) return;
    const url = new URL(req.url, 'https://local.invalid');
    const token = url.searchParams.get('token') || '';
    const sessionId = url.searchParams.get('session') || '';
    const payload = verifyToken(token, ctx.config.tokenSecret);
    let authorized;
    if (payload?.typ === 'collection-download') {
      const account = await optionalAccount(ctx, req);
      authorized = await authorizeCollectionDownload({
        store: ctx.store, config: ctx.config, token, account,
      });
    } else {
      authorized = await authorizeGrantDownload({
        store: ctx.store, config: ctx.config, token, sessionId,
      });
    }

    if (req.method === 'HEAD') {
      const head = await ctx.store.headFile(authorized.filePathname);
      if (!head) throw new DomainError('download_file_not_found', 404);
      res.statusCode = 200;
      setDownloadHeaders(res, { ...authorized, head });
      res.end();
      return;
    }

    // Primeiro toque no link pós-compra: confirma que o arquivo existe,
    // consome 1 download e redireciona para a mesma rota com uma sessão
    // curta. As requisições Range/retomada dessa sessão não contam de novo.
    if (authorized.kind === 'grant' && !authorized.resumed) {
      const head = await ctx.store.headFile(authorized.filePathname);
      if (!head) throw new DomainError('download_file_not_found', 404);
      const { sessionId: newSessionId } = await commitGrantDownload({
        store: ctx.store, config: ctx.config, authorized,
      });
      const location = `/api/download?token=${encodeURIComponent(token)}&session=${encodeURIComponent(newSessionId)}`;
      res.statusCode = 302;
      res.setHeader('location', location);
      res.setHeader('cache-control', 'private, no-store');
      res.end();
      return;
    }

    const range = req.headers?.range || req.headers?.Range;
    const opened = await ctx.store.openDownload(authorized.filePathname, {
      range: typeof range === 'string' && /^bytes=\d*-\d*$/.test(range.trim()) ? range.trim() : undefined,
      ifRange: req.headers?.['if-range'] || req.headers?.['If-Range'],
      expiresAtMs: Date.now() + ctx.config.signedUrlTtlMs,
    });
    if (!opened) throw new DomainError('download_file_not_found', 404);
    res.statusCode = opened.statusCode || 200;
    setDownloadHeaders(res, { ...authorized, opened });
    if (opened.statusCode === 416 && Number.isFinite(opened.sizeBytes)) {
      res.setHeader('content-range', `bytes */${opened.sizeBytes}`);
      res.removeHeader?.('content-length');
    }
    await pipeDownload(req, res, opened.stream);
  } catch (error) {
    if (res.headersSent || res.writableEnded) {
      res.destroy?.(error);
      return;
    }
    handleError(res, error);
  }
}

export async function mercadoPagoWebhookHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
    const event = await ctx.payment.verifyWebhook({ req, body });
    // Resolve somente pelo data.id assinado; external_reference do corpo não é assinado.
    const providerId = String(event.providerOrderId || '');
    if (!/^[A-Za-z0-9_-]{3,128}$/.test(providerId)) {
      return sendJson(res, 200, { ok: true, ignored: true });
    }
    const index = await ctx.store.getJson(`system/payment-index/${providerId}.json`);
    const orderId = index?.orderId || null;
    if (!orderId || !/^[A-Za-z0-9_-]{3,128}$/.test(orderId)) {
      // Evento assinado desconhecido: 200 para não gerar retries infinitos.
      console.error('webhook_unknown_order');
      return sendJson(res, 200, { ok: true, ignored: true });
    }
    const before = await ctx.store.getJson(`system/orders/${orderId}.json`);
    if (!before) return sendJson(res, 200, { ok: true, ignored: true });
    const order = await refreshOrderFromProvider({
      store: ctx.store, payment: ctx.payment, stripe: ctx.stripe, orderId, force: true,
    });
    await maybeEmailPaid(ctx, req, before.status, order, null);
    sendJson(res, 200, { ok: true, status: order.status });
  } catch (error) { handleError(res, error); }
}

function stripeObjectId(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value.id === 'string') return value.id;
  return null;
}

async function resolveStripeOrderId(ctx, object) {
  const candidates = [
    object?.id,
    stripeObjectId(object?.payment_intent),
    stripeObjectId(object?.charge),
    stripeObjectId(object?.latest_charge),
  ].filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{3,200}$/.test(id));
  for (const id of candidates) {
    const index = await ctx.store.getJson(`system/payment-index/${id}.json`);
    if (index?.orderId && /^[A-Za-z0-9_-]{3,128}$/.test(index.orderId)) {
      return index.orderId;
    }
  }
  const metadataOrderId = object?.metadata?.order_id;
  if (typeof metadataOrderId === 'string'
      && /^[A-Za-z0-9_-]{3,128}$/.test(metadataOrderId)) {
    const order = await ctx.store.getJson(`system/orders/${metadataOrderId}.json`);
    if (order?.payment?.provider === 'stripe') return metadataOrderId;
  }
  return null;
}

export async function stripeWebhookHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    const rawBody = await readRawBody(req);
    const event = ctx.stripe.verifyWebhook({
      rawBody,
      signatureHeader: req.headers?.['stripe-signature']
        || req.headers?.['Stripe-Signature'] || '',
    });
    if (!/^[A-Za-z0-9_-]{3,200}$/.test(event.id)) {
      return sendJson(res, 200, { ok: true, ignored: true });
    }
    const eventPath = `system/stripe-events/${event.id}.json`;
    const already = await ctx.store.getJson(eventPath);
    if (already?.processedAt) {
      return sendJson(res, 200, { ok: true, duplicate: true });
    }

    const object = event.data?.object || {};
    const orderId = await resolveStripeOrderId(ctx, object);
    if (!orderId) {
      await ctx.store.putJson(eventPath, {
        type: event.type, processedAt: new Date().toISOString(), ignored: true,
      });
      return sendJson(res, 200, { ok: true, ignored: true });
    }
    const before = await ctx.store.getJson(`system/orders/${orderId}.json`);
    if (!before || before.payment?.provider !== 'stripe') {
      return sendJson(res, 200, { ok: true, ignored: true });
    }

    let order = before;
    if ([
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.expired',
      'payment_intent.succeeded',
      'payment_intent.canceled',
    ].includes(event.type)) {
      order = await refreshOrderFromProvider({
        store: ctx.store, payment: ctx.payment, stripe: ctx.stripe,
        orderId, force: true,
      });
    } else if (event.type === 'checkout.session.async_payment_failed') {
      order = await refreshOrderFromProvider({
        store: ctx.store, payment: ctx.payment, stripe: ctx.stripe,
        orderId, force: true,
      });
    } else if (event.type === 'payment_intent.payment_failed') {
      // Falha de uma tentativa não cancela a sessão: ela pode tentar outro
      // cartão. Só reconsultamos para atualizar IDs/status, sem liberar.
      order = await refreshOrderFromProvider({
        store: ctx.store, payment: ctx.payment, stripe: ctx.stripe,
        orderId, force: false,
      });
    } else if ([
      'charge.refunded',
      'refund.created',
      'refund.updated',
      'refund.failed',
    ].includes(event.type)) {
      const chargeId = event.type === 'charge.refunded'
        ? object.id
        : stripeObjectId(object.charge);
      if (chargeId) {
        order = await applyStripeChargeStatus({
          store: ctx.store, stripe: ctx.stripe, orderId, chargeId,
        });
      }
    } else if ([
      'charge.dispute.created',
      'charge.dispute.updated',
      'charge.dispute.closed',
      'charge.dispute.funds_withdrawn',
      'charge.dispute.funds_reinstated',
    ].includes(event.type)) {
      if (object.id) {
        order = await applyStripeDisputeStatus({
          store: ctx.store, stripe: ctx.stripe, orderId, disputeId: object.id,
        });
      }
    } else {
      await ctx.store.putJson(eventPath, {
        type: event.type, orderId, processedAt: new Date().toISOString(), ignored: true,
      });
      return sendJson(res, 200, { ok: true, ignored: true });
    }

    await maybeEmailPaid(ctx, req, before.status, order, null);
    await ctx.store.putJson(eventPath, {
      type: event.type, orderId, processedAt: new Date().toISOString(),
    });
    sendJson(res, 200, { ok: true, status: order.status });
  } catch (error) { handleError(res, error); }
}

export async function accountRegisterHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    if (!rateLimit(clientKey(req, 'account-register'), { limit: 10, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    const { account, sessionToken, verificationToken } = await registerAccount({
      store: ctx.store, config: ctx.config,
      name: body.name, email: body.email, password: body.password, language: body.language,
    });
    // Falha do Brevo não apaga a conta: ela entra, vê o aviso e pode reenviar.
    await sendConfirmationEmail(ctx, req, account, verificationToken);
    await notifyOwner(ctx, 'owner_account_email_failed',
      () => ctx.email.sendOwnerNewAccount({ account }));
    res.setHeader('set-cookie', customerCookieHeader(sessionToken, ctx));
    sendJson(res, 201, { account: publicAccount(account) });
  } catch (error) { handleError(res, error); }
}

export async function accountLoginHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    const body = await readJson(req);
    const email = normalizeEmail(body.email);
    if (!rateLimit(clientKey(req, 'account-login'), { limit: 10, windowMs: 10 * 60_000 })
        || !rateLimit(`account-login-email:${email}`, { limit: 10, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const { account, sessionToken } = await loginAccount({
      store: ctx.store, config: ctx.config, email, password: body.password,
    });
    res.setHeader('set-cookie', customerCookieHeader(sessionToken, ctx));
    sendJson(res, 200, { account: publicAccount(account) });
  } catch (error) { handleError(res, error); }
}

export async function accountConfirmEmailHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    if (!rateLimit(clientKey(req, 'account-confirm-email'), { limit: 20, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    const { account, status } = await confirmEmailVerification({
      store: ctx.store, token: body.token,
    });
    await maybeSendWelcomeEmail(ctx, req, account);
    sendJson(res, 200, { status, account: publicAccount(account) });
  } catch (error) { handleError(res, error); }
}

export async function accountResendConfirmationHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    const body = await readJson(req);
    const account = await optionalAccount(ctx, req);
    const email = normalizeEmail(body.email || account?.email);
    const allowed = rateLimit(clientKey(req, 'account-resend-confirmation'), {
      limit: 10, windowMs: 60 * 60_000,
    }) && rateLimit(`account-resend-confirmation-email:${email}`, {
      limit: 5, windowMs: 60 * 60_000,
    });
    if (allowed) {
      const issued = await issueEmailVerification({ store: ctx.store, email })
        .catch(() => null);
      if (issued) {
        await sendConfirmationEmail(ctx, req, issued.account, issued.verificationToken);
      }
    }
    // Sempre a mesma resposta: não revela se existe conta nem se já confirmou.
    sendJson(res, 200, { ok: true });
  } catch (error) { handleError(res, error); }
}

export async function accountRequestPasswordResetHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    const body = await readJson(req);
    const email = normalizeEmail(body.email);
    const allowed = rateLimit(clientKey(req, 'account-password-reset'), {
      limit: 10, windowMs: 60 * 60_000,
    }) && rateLimit(`account-password-reset-email:${email}`, {
      limit: 5, windowMs: 60 * 60_000,
    });
    if (allowed) {
      const issued = await issuePasswordReset({
        store: ctx.store, email, language: body.language,
      }).catch(() => null);
      if (issued && ctx.email.enabled !== false) {
        try {
          const result = await ctx.email.sendPasswordReset({
            account: issued.account,
            resetUrl: `${publicBaseUrl(ctx, req)}/colecao.html?reset=${encodeURIComponent(issued.resetToken)}`,
          });
          if (!result?.sent) logEmailFailure('password_reset_email_failed', result);
        } catch (error) {
          console.error('password_reset_email_failed', error?.code || error?.name || 'unknown');
        }
      }
    }
    // Sempre a mesma resposta: não revela se o e-mail tem conta.
    sendJson(res, 200, { ok: true });
  } catch (error) { handleError(res, error); }
}

export async function accountResetPasswordHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    if (!rateLimit(clientKey(req, 'account-reset-password'), { limit: 20, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    const { account, sessionToken } = await resetPassword({
      store: ctx.store, config: ctx.config, token: body.token, password: body.password,
    });
    // Senha trocada: já entra na coleção com a sessão nova.
    res.setHeader('set-cookie', customerCookieHeader(sessionToken, ctx));
    sendJson(res, 200, { account: publicAccount(account) });
  } catch (error) { handleError(res, error); }
}

export async function accountLogoutHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    res.setHeader('set-cookie', customerCookieHeader('', ctx, { clear: true }));
    sendJson(res, 200, { ok: true });
  } catch (error) { handleError(res, error); }
}

export async function accountMeHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET'])) return;
    const account = await requireAccount(ctx, req);
    sendJson(res, 200, { account: publicAccount(account) });
  } catch (error) { handleError(res, error); }
}

export async function accountCollectionHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET'])) return;
    const account = await requireAccount(ctx, req);
    const items = await listCustomerCollection({ store: ctx.store, account });
    sendJson(res, 200, { account: publicAccount(account), items });
  } catch (error) { handleError(res, error); }
}

// Capa do áudio para a coleção: só para conta logada e e-mail confirmado.
export async function accountCoverHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET', 'HEAD'])) return;
    const account = await requireAccount(ctx, req);
    if (!isEmailVerified(account)) throw new DomainError('email_not_verified', 403);
    const productId = new URL(req.url || '/', 'https://local.invalid').searchParams.get('productId') || '';
    const cover = await openProductCover({ store: ctx.store, productId });
    if (!cover) throw new DomainError('cover_not_found', 404);
    res.statusCode = 200;
    res.setHeader('content-type', cover.contentType);
    res.setHeader('cache-control', 'private, max-age=86400');
    res.setHeader('x-content-type-options', 'nosniff');
    if (Number.isFinite(cover.contentLength) && cover.contentLength > 0) {
      res.setHeader('content-length', String(cover.contentLength));
    }
    if (req.method === 'HEAD') { res.end(); return; }
    await pipeDownload(req, res, cover.stream);
  } catch (error) {
    if (res.headersSent || res.writableEnded) { res.destroy?.(error); return; }
    handleError(res, error);
  }
}

// Capa pública dos áudios à venda (tela de pagamento). Não exige conta.
export async function productCoverHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['GET', 'HEAD'])) return;
    const productId = new URL(req.url || '/', 'https://local.invalid').searchParams.get('productId') || '';
    const cover = await openPublicProductCover({ store: ctx.store, productId });
    if (!cover) throw new DomainError('cover_not_found', 404);
    res.statusCode = 200;
    res.setHeader('content-type', cover.contentType);
    res.setHeader('cache-control', 'public, max-age=3600');
    res.setHeader('x-content-type-options', 'nosniff');
    if (Number.isFinite(cover.contentLength) && cover.contentLength > 0) {
      res.setHeader('content-length', String(cover.contentLength));
    }
    if (req.method === 'HEAD') { res.end(); return; }
    await pipeDownload(req, res, cover.stream);
  } catch (error) {
    if (res.headersSent || res.writableEnded) { res.destroy?.(error); return; }
    handleError(res, error);
  }
}

export async function accountDownloadHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    const account = await requireAccount(ctx, req);
    if (!rateLimit(`account-download:${account.id}`, { limit: 120, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    const download = await createCollectionDownload({
      store: ctx.store, config: ctx.config, account,
      orderId: body.orderId, productId: body.productId,
    });
    sendJson(res, 200, download);
  } catch (error) { handleError(res, error); }
}

// Uma única Function para a conta, para caber no limite gratuito da Vercel.
export async function accountHandler(req, res, ctx = context()) {
  const url = new URL(req.url || '/', 'https://local.invalid');
  const action = url.searchParams.get('action') || '';
  const routes = {
    register: accountRegisterHandler,
    login: accountLoginHandler,
    'confirm-email': accountConfirmEmailHandler,
    'resend-confirmation': accountResendConfirmationHandler,
    'request-password-reset': accountRequestPasswordResetHandler,
    'reset-password': accountResetPasswordHandler,
    logout: accountLogoutHandler,
    me: accountMeHandler,
    collection: accountCollectionHandler,
    download: accountDownloadHandler,
    cover: accountCoverHandler,
    // Novidades mora aqui para não passar de 12 funções na Vercel gratuita.
    newsletter: newsletterHandler,
    'product-cover': productCoverHandler,
  };
  if (!routes[action]) return sendJson(res, 404, { error: 'not_found' });
  return routes[action](req, res, ctx);
}

export async function adminLoginHandler(req, res, ctx = context()) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    assertSameOrigin(req);
    const action = new URL(req.url || '/', 'https://local.invalid').searchParams.get('action') || '';
    // Ao abrir/recarregar o Admin: se a sessão ainda vale, entra direto
    // (e renova os 5 dias). Sem sessão válida, pede a senha.
    if (action === 'session') {
      const payload = await requireAdmin(req, ctx.env, Date.now(), ctx.store);
      const token = issueAdminSession({ env: ctx.env, version: payload.ver || 0 });
      res.setHeader('set-cookie', adminCookieHeader(token, {
        secure: ctx.env.NODE_ENV !== 'development',
      }));
      sendJson(res, 200, { ok: true });
      return;
    }
    // Sair encerra a sessão de verdade (apaga o cookie).
    if (action === 'logout') {
      res.setHeader('set-cookie', adminClearCookieHeader({
        secure: ctx.env.NODE_ENV !== 'development',
      }));
      sendJson(res, 200, { ok: true });
      return;
    }
    // "Esqueceu a senha?": o link vai somente para o e-mail da dona.
    // A resposta é sempre a mesma, sem revelar nada para visitantes.
    if (action === 'forgot-password') {
      const allowed = rateLimit(clientKey(req, 'admin-forgot-password'), {
        limit: 5, windowMs: 60 * 60_000,
      });
      if (allowed) {
        const issued = await issueAdminPasswordReset({ store: ctx.store }).catch(() => null);
        if (issued && ctx.email.enabled !== false) {
          try {
            const result = await ctx.email.sendOwnerAdminPasswordReset({
              resetUrl: `${publicBaseUrl(ctx, req)}/admin.html?reset=${encodeURIComponent(issued.resetToken)}`,
            });
            if (!result?.sent) logEmailFailure('admin_password_reset_email_failed', result);
          } catch (error) {
            console.error('admin_password_reset_email_failed', error?.code || error?.name || 'unknown');
          }
        }
      }
      sendJson(res, 200, { ok: true });
      return;
    }
    if (action === 'reset-password') {
      if (!rateLimit(clientKey(req, 'admin-reset-password'), { limit: 10, windowMs: 10 * 60_000 })) {
        throw new DomainError('rate_limited', 429);
      }
      const body = await readJson(req);
      const token = await resetAdminPassword({
        store: ctx.store, env: ctx.env, token: body.token, password: body.password,
      });
      // Senha nova salva: já entra no Admin com a sessão nova.
      res.setHeader('set-cookie', adminCookieHeader(token, {
        secure: ctx.env.NODE_ENV !== 'development',
      }));
      sendJson(res, 200, { ok: true });
      return;
    }
    if (!rateLimit(clientKey(req, 'admin-login'), { limit: 10, windowMs: 10 * 60_000 })) {
      throw new DomainError('rate_limited', 429);
    }
    const body = await readJson(req);
    const token = await adminLoginWithStore({
      store: ctx.store, password: body.password, env: ctx.env,
    });
    res.setHeader('set-cookie', adminCookieHeader(token, {
      secure: ctx.env.NODE_ENV !== 'development',
    }));
    sendJson(res, 200, { ok: true });
  } catch (error) { handleError(res, error); }
}

export async function adminProductsHandler(req, res, ctx = context()) {
  try {
    // Sessão do Admin (cookie) ou senha do Admin no cabeçalho, para checagem
    // automática dos avisos sem abrir o navegador.
    const headerPassword = req.headers?.['x-admin-password']
      || String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    const headerOk = headerPassword
      ? await verifyAdminPassword({
        store: ctx.store, password: headerPassword, env: ctx.env,
      }).catch(() => false)
      : false;
    if (!headerOk) {
      await requireAdmin(req, ctx.env, Date.now(), ctx.store);
    }
    if (req.method === 'GET') {
      const url = new URL(req.url || '/', 'https://local.invalid');
      if (url.searchParams.get('action') === 'cover') {
        // Capa na lista do admin, inclusive de áudio indisponível (só logada).
        const cover = await openProductCover({
          store: ctx.store, productId: url.searchParams.get('productId') || '',
        });
        if (!cover) throw new DomainError('cover_not_found', 404);
        res.statusCode = 200;
        res.setHeader('content-type', cover.contentType);
        res.setHeader('cache-control', 'private, max-age=3600');
        res.setHeader('x-content-type-options', 'nosniff');
        if (Number.isFinite(cover.contentLength) && cover.contentLength > 0) {
          res.setHeader('content-length', String(cover.contentLength));
        }
        await pipeDownload(req, res, cover.stream);
        return;
      }

      if (url.searchParams.get('action') === 'events') {
        // Avisos recentes (cadastros e compras pagas) para checagem da dona.
        // Sem senha/hash/token: só nome, e-mail, produto, valor e data.
        const sinceMs = Date.parse(url.searchParams.get('since') || '');
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
        const [accountPaths, orderPaths] = await Promise.all([
          ctx.store.listJsonPaths('system/accounts/'),
          ctx.store.listJsonPaths('system/orders/'),
        ]);
        const [accounts, orders] = await Promise.all([
          Promise.all(accountPaths.map((path) => ctx.store.getJson(path).catch(() => null))),
          Promise.all(orderPaths.map((path) => ctx.store.getJson(path).catch(() => null))),
        ]);
        // Cliente apagada do histórico não aparece nos avisos.
        const ocultas = new Set(accounts.filter((a) => a?.adminHiddenAt)
          .map((a) => (a.email || '').toLowerCase()));
        const events = [
          ...accounts.filter((a) => a?.id && a?.email && !a.adminHiddenAt).map((a) => ({
            type: 'account_created',
            at: a.createdAt || null,
            name: a.name || null,
            email: a.email,
            emailVerified: Boolean(a.emailVerifiedAt),
          })),
          ...orders.filter((o) => o?.id && o.status === 'paid' && !o.grantedByAdmin
            && !ocultas.has((o.customer?.email || '').toLowerCase())).map((o) => ({
            type: 'order_paid',
            at: o.paidAt || o.createdAt || null,
            name: o.customer?.name || null,
            email: o.customer?.email || null,
            items: Array.isArray(o.items) ? o.items.map((i) => i.name).filter(Boolean) : [],
            totalCents: Number.isInteger(o.totalCents) ? o.totalCents : null,
            currency: o.currency || 'BRL',
            paymentMethod: o.payment?.provider === 'stripe' || o.paymentMethod === 'stripe'
              ? 'stripe' : 'pix',
          })),
        ]
          .filter((e) => !Number.isFinite(sinceMs) || Date.parse(e.at || '') > sinceMs)
          .sort((a, b) => Date.parse(b.at || '') - Date.parse(a.at || ''))
          .slice(0, limit);
        return sendJson(res, 200, { events, checkedAt: new Date().toISOString() });
      }
      if (url.searchParams.get('action') === 'sales') {
        // Resumo de vendas da dona: hoje, semana (segunda a domingo) e mês,
        // no horário de São Paulo, + áudio que mais vende. Só compras pagas
        // reais: presente/adicionado manualmente não conta como venda.
        const orderPaths = await ctx.store.listJsonPaths('system/orders/');
        const orders = await Promise.all(
          orderPaths.map((path) => ctx.store.getJson(path).catch(() => null)),
        );
        const vendas = orders.filter((o) => o?.id && o.status === 'paid' && !o.grantedByAdmin);
        const agora = new Date();
        const partes = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(agora);
        const ano = Number(partes.find((p) => p.type === 'year').value);
        const mes = Number(partes.find((p) => p.type === 'month').value);
        const dia = Number(partes.find((p) => p.type === 'day').value);
        // São Paulo é UTC-3 (sem horário de verão): meia-noite lá = 03:00 UTC.
        const inicioHoje = Date.UTC(ano, mes - 1, dia, 3);
        const diaSemana = new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay(); // 0=domingo
        const desdeSegunda = (diaSemana + 6) % 7;
        const inicioSemana = inicioHoje - desdeSegunda * 86400_000;
        const inicioMes = Date.UTC(ano, mes - 1, 1, 3);
        const resumo = (desde) => {
          const doPeriodo = vendas.filter((o) => Date.parse(o.paidAt || o.createdAt || '') >= desde);
          return {
            totalCents: doPeriodo.reduce((soma, o) => soma + (Number.isInteger(o.totalCents) ? o.totalCents : 0), 0),
            sales: doPeriodo.length,
            audios: doPeriodo.reduce((n, o) => n + (Array.isArray(o.items) ? o.items.length : 0), 0),
          };
        };
        const porAudio = new Map();
        for (const o of vendas) {
          const itens = Array.isArray(o.items) ? o.items : [];
          const subtotal = itens.reduce((soma, i) => soma + (Number.isInteger(i.priceCents) ? i.priceCents : 0), 0);
          // Com cupom, o valor por áudio é proporcional ao que foi pago.
          const pago = Number.isInteger(o.totalCents) ? o.totalCents : subtotal;
          let distribuido = 0;
          itens.forEach((item, indice) => {
            const preco = Number.isInteger(item.priceCents) ? item.priceCents : 0;
            const parte = indice === itens.length - 1
              ? pago - distribuido
              : (subtotal > 0 ? Math.round((preco * pago) / subtotal) : 0);
            distribuido += parte;
            const atual = porAudio.get(item.productId) || {
              productId: item.productId, name: item.name, quantity: 0, totalCents: 0,
            };
            atual.quantity += 1;
            atual.totalCents += parte;
            atual.name = item.name || atual.name;
            porAudio.set(item.productId, atual);
          });
        }
        const ranking = [...porAudio.values()]
          .sort((a, b) => b.quantity - a.quantity || b.totalCents - a.totalCents)
          .slice(0, 5);
        return sendJson(res, 200, {
          today: resumo(inicioHoje),
          week: resumo(inicioSemana),
          month: resumo(inicioMes),
          bestSeller: ranking[0] || null,
          ranking,
          currency: 'BRL',
          checkedAt: agora.toISOString(),
        });
      }
      if (url.searchParams.get('action') === 'customers') {
        // Aba Clientes: UMA listagem só (prefixo system/) traz contas,
        // pedidos e inscrições de novidades. Nada de listar várias vezes
        // nem repetir em erro: listagem tem limite de ritmo no Blob.
        // Cache curto em memória para reabrir a aba sem gastar chamada.
        if (customersCache && Date.now() - customersCache.at < 30_000) {
          return sendJson(res, 200, customersCache.payload);
        }
        const paths = await ctx.store.listJsonPaths('system/');
        const wanted = paths.filter((p) =>
          p.startsWith('system/accounts/') || p.startsWith('system/orders/')
          || p.startsWith('system/newsletter/'));
        const records = await Promise.all(
          wanted.map(async (path) => [path, await ctx.store.getJson(path).catch(() => null)]),
        );
        const accounts = [], orders = [], subscribers = [];
        for (const [path, rec] of records) {
          if (!rec) continue;
          if (path.startsWith('system/accounts/')) accounts.push(rec);
          else if (path.startsWith('system/orders/')) orders.push(rec);
          else if (rec.name && normalizeEmail(rec.email)) subscribers.push({
            name: String(rec.name), email: normalizeEmail(rec.email),
            language: ['pt', 'en', 'es'].includes(rec.language) ? rec.language : null,
            createdAt: rec.createdAt || null,
          });
        }
        subscribers.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
        const inscricaoPorEmail = new Map(subscribers.map((p) => [p.email, p]));
        const paid = orders.filter((o) => o?.id && o.status === 'paid');
        const customers = accounts.filter((a) => a?.id && a?.email).map((a) => ({
          name: a.name || null,
          email: a.email,
          createdAt: a.createdAt || null,
          emailVerified: Boolean(a.emailVerifiedAt),
          hidden: Boolean(a.adminHiddenAt),
          newsletterSubscribed: inscricaoPorEmail.has(a.email.toLowerCase()),
          newsletterSubscribedAt: inscricaoPorEmail.get(a.email.toLowerCase())?.createdAt || null,
          purchases: paid
            .filter((o) => (o.customer?.email || '').toLowerCase() === a.email.toLowerCase() || (o.giftRecipient?.email || '').toLowerCase() === a.email.toLowerCase())
            .map((o) => ({
              at: o.paidAt || o.createdAt || null,
              items: Array.isArray(o.items) ? o.items.map((i) => i.name).filter(Boolean) : [],
              productIds: Array.isArray(o.items) ? o.items.map((i) => i.productId).filter(Boolean) : [],
              totalCents: Number.isInteger(o.totalCents) ? o.totalCents : null,
              discountCents: Number.isInteger(o.discountCents) ? o.discountCents : 0,
              couponCode: o.couponCode || null,
              currency: o.currency || 'BRL',
              manual: Boolean(o.grantedByAdmin),
              orderId: o.id,
              gift: Boolean(o.gift),
              giftFrom: o.giftFrom || null,
              giftRecipient: o.giftRecipient || null,
              giftMessage: o.giftMessage || null,
              buyerName: o.customer?.name || null,
              buyerEmail: o.customer?.email || null,
              paymentMethod: o.grantedByAdmin ? 'manual'
                : o.payment?.provider === 'stripe' || o.paymentMethod === 'stripe' ? 'stripe' : 'pix',
            }))
            .sort((x, y) => Date.parse(y.at || '') - Date.parse(x.at || '')),
        })).sort((x, y) => Date.parse(y.createdAt || '') - Date.parse(x.createdAt || ''));
        const payload = { customers, newsletterSubscribers: subscribers, checkedAt: new Date().toISOString() };
        customersCache = { at: Date.now(), payload };
        return sendJson(res, 200, payload);
      }
      if (url.searchParams.get('action') === 'notas-encomenda') {
        const notas = await listarNotasEncomenda({ store: ctx.store });
        return sendJson(res, 200, { notas, checkedAt: new Date().toISOString() });
      }
      if (url.searchParams.get('action') === 'coupons') {
        // Aba Cupons do Admin: códigos criados pela dona, com usos.
        const coupons = await listCouponsWithUses(ctx.store);
        return sendJson(res, 200, { coupons, checkedAt: new Date().toISOString() });
      }
      if (url.searchParams.get('action') === 'blob-inventory') {
        if (blobCache && Date.now() - blobCache.at < 30_000) {
          return sendJson(res, 200, blobCache.payload);
        }
        const inventario = await blobInventory(ctx.store, ctx.config);
        const payload = { inventario, checkedAt: new Date().toISOString() };
        blobCache = { at: Date.now(), payload };
        return sendJson(res, 200, payload);
      }
      const catalog = await getCatalog(ctx.store, ctx.config);
      return sendJson(res, 200, { products: catalog.products });
    }
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
    if (body?.action === 'set-active') {
      const product = await setProductActive({
        store: ctx.store, config: ctx.config, id: body.id, active: body.active,
      });
      return sendJson(res, 200, { product });
    }
    if (body?.action === 'grant') {
      // Dona adiciona um áudio à conta da cliente, sem cobrança. A cliente
      // recebe e-mail avisando (com nome de quem presenteou, se presente).
      // Falha de e-mail não desfaz a adição: avisa no retorno.
      customersCache = null;
      const granted = await grantProductToCustomer({
        store: ctx.store, config: ctx.config, email: body.email, productId: body.productId,
        gift: body.gift, giftFrom: body.giftFrom,
      });
      const base = publicBaseUrl(ctx, req);
      let emailSent = false;
      try {
        const result = await ctx.email.sendAudioGranted({
          order: granted.order,
          collectionUrl: `${base}/colecao.html`,
          coverUrl: `${base}/capa/${encodeURIComponent(granted.product.id)}.png`,
        });
        emailSent = Boolean(result?.sent);
      } catch { emailSent = false; }
      return sendJson(res, 201, { granted: true, product: granted.product, emailSent });
    }
    if (body?.action === 'hide-customer' || body?.action === 'unhide-customer') {
      // Dona apaga a cliente só do histórico do Admin (ou desfaz). A conta,
      // o acesso e a coleção da pessoa continuam intactos.
      customersCache = null;
      const result = await setCustomerAdminHidden({
        store: ctx.store, email: body.email, hidden: body.action === 'hide-customer',
      });
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (body?.action === 'announce-audio') {
      // Anunciar áudio novo: teste vai SOMENTE para a dona; o envio real vai
      // para quem pediu novidades. Uma listagem só, sem repetir em erro.
      if (!rateLimit(clientKey(req, 'admin-announce-audio'), { limit: 10, windowMs: 60 * 60_000 })) {
        throw new DomainError('rate_limited', 429);
      }
      const catalog = await getCatalog(ctx.store, ctx.config);
      const product = (catalog.products || []).find((p) => p.id === body.productId);
      if (!product || product.active !== true) throw new DomainError('product_not_found', 404);
      const base = publicBaseUrl(ctx, req);
      const anuncio = {
        product, storeUrl: `${base}/`,
        coverUrl: `${base}/capa/${encodeURIComponent(product.id)}.png`,
      };
      if (body.mode !== 'subscribers') {
        const result = await ctx.email.sendNewAudioAnnouncement({
          ...anuncio, test: true,
          toEmail: normalizeEmail(ctx.env.OWNER_NOTIFY_EMAIL || 'prettypoisoncontact@gmail.com'),
          toName: 'Pretty',
        });
        if (!result?.sent) throw new DomainError('email_not_sent', 502);
        return sendJson(res, 200, { ok: true, test: true, sent: 1 });
      }
      const paths = await ctx.store.listJsonPaths('system/newsletter/');
      const records = await Promise.all(paths.map((path) => ctx.store.getJson(path).catch(() => null)));
      const seen = new Set(); const recipients = [];
      for (const rec of records) {
        const email = normalizeEmail(rec?.email);
        if (!email || seen.has(email)) continue;
        seen.add(email); recipients.push({ email, name: String(rec.name || '').trim() });
      }
      let sent = 0, failed = 0;
      for (const r of recipients.slice(0, 300)) {
        const result = await ctx.email.sendNewAudioAnnouncement({
          ...anuncio, toEmail: r.email, toName: r.name,
        }).catch(() => null);
        if (result?.sent) sent += 1; else failed += 1;
      }
      return sendJson(res, 200, { ok: true, sent, failed, total: recipients.length });
    }
    if (body?.action === 'announce-coupon') {
      // Anunciar cupom: teste vai SOMENTE para a dona; o envio real vai
      // para quem pediu novidades. Só cupom ativo e dentro da validade.
      if (!rateLimit(clientKey(req, 'admin-announce-coupon'), { limit: 10, windowMs: 60 * 60_000 })) {
        throw new DomainError('rate_limited', 429);
      }
      const coupons = await getCoupons(ctx.store);
      const coupon = coupons.find((c) => normalizeCouponCode(c.code) === normalizeCouponCode(body.code));
      if (!coupon) throw new DomainError('coupon_not_found', 404);
      if (!coupon.active) throw new DomainError('coupon_inactive', 400);
      if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) {
        throw new DomainError('coupon_expired', 400);
      }
      const base = publicBaseUrl(ctx, req);
      const anuncio = { coupon, storeUrl: `${base}/` };
      if (body.mode !== 'subscribers') {
        const result = await ctx.email.sendCouponAnnouncement({
          ...anuncio, test: true,
          toEmail: normalizeEmail(ctx.env.OWNER_NOTIFY_EMAIL || 'prettypoisoncontact@gmail.com'),
          toName: 'Pretty',
        });
        if (!result?.sent) throw new DomainError('email_not_sent', 502);
        return sendJson(res, 200, { ok: true, test: true, sent: 1 });
      }
      const paths = await ctx.store.listJsonPaths('system/newsletter/');
      const records = await Promise.all(paths.map((path) => ctx.store.getJson(path).catch(() => null)));
      const seen = new Set(); const recipients = [];
      for (const rec of records) {
        const email = normalizeEmail(rec?.email);
        if (!email || seen.has(email)) continue;
        seen.add(email); recipients.push({ email, name: String(rec.name || '').trim() });
      }
      let sent = 0, failed = 0;
      for (const r of recipients.slice(0, 300)) {
        const result = await ctx.email.sendCouponAnnouncement({
          ...anuncio, toEmail: r.email, toName: r.name,
        }).catch(() => null);
        if (result?.sent) sent += 1; else failed += 1;
      }
      return sendJson(res, 200, { ok: true, sent, failed, total: recipients.length });
    }
    if (body?.action === 'nota-encomenda') {
      // Notinha de encomenda de combo: número aleatório único, guardado.
      const nota = await gerarNotaEncomenda({ store: ctx.store, input: body.nota || {} });
      return sendJson(res, 201, { nota });
    }
    if (body?.action === 'nota-encomenda-excluir') {
      // Exclui do histórico; o número continua reservado, nunca repete.
      const result = await excluirNotaEncomenda({ store: ctx.store, numero: body.numero });
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (body?.action === 'coupon-save') {
      const coupon = await upsertCoupon({ store: ctx.store, input: body.coupon || {} });
      return sendJson(res, 201, { coupon });
    }
    if (body?.action === 'coupon-toggle') {
      const coupon = await setCouponActive({
        store: ctx.store, code: body.code, active: body.active === true,
      });
      return sendJson(res, 200, { coupon });
    }
    if (body?.action === 'coupon-delete') {
      const result = await deleteCoupon({ store: ctx.store, code: body.code });
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (body?.action === 'blob-cleanup') {
      blobCache = null;
      const result = await cleanupBlobOrphans(ctx.store, ctx.config);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (body?.action === 'delete') {
      const product = await deleteProduct({
        store: ctx.store, config: ctx.config, id: body.id,
        confirmPurchases: body.confirmPurchases === true,
      });
      return sendJson(res, 200, { product, deleted: true, deletedFromBlob: true });
    }
    const product = await upsertProduct({ store: ctx.store, config: ctx.config, input: body });
    sendJson(res, 201, { product });
  } catch (error) { handleError(res, error); }
}
