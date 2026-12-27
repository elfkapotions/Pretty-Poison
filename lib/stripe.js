import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from './domain.js';

const API_BASE = 'https://api.stripe.com';
export const STRIPE_API_VERSION = '2026-01-28.clover';

function appendForm(form, key, value) {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => appendForm(form, `${key}[${index}]`, item));
    return;
  }
  if (typeof value === 'object') {
    for (const [childKey, childValue] of Object.entries(value)) {
      appendForm(form, `${key}[${childKey}]`, childValue);
    }
    return;
  }
  form.append(key, String(value));
}

export function stripeFormBody(value) {
  const form = new URLSearchParams();
  for (const [key, childValue] of Object.entries(value || {})) {
    appendForm(form, key, childValue);
  }
  return form;
}

function keyMode(secretKey) {
  if (/^(rk|sk)_test_/.test(secretKey)) return 'test';
  if (/^(rk|sk)_live_/.test(secretKey)) return 'live';
  return null;
}

export class StripePayment {
  constructor({
    secretKey,
    webhookSecret,
    vercelEnv = '',
    fetchFn = fetch,
  } = {}) {
    this.secretKey = String(secretKey || '').trim();
    this.webhookSecret = String(webhookSecret || '').trim();
    this.vercelEnv = String(vercelEnv || '');
    this.fetchFn = fetchFn;
  }

  get mode() {
    return keyMode(this.secretKey);
  }

  // Na versão de teste só aceitamos chave de teste. Isso impede que uma
  // chave de produção colada por engano em Preview cobre dinheiro real.
  // Em Production, o inverso: chave de teste não libera venda real.
  get enabled() {
    if (!this.mode) return false;
    if (this.vercelEnv === 'production') return this.mode === 'live';
    return this.mode === 'test';
  }

  get webhookEnabled() {
    return /^whsec_/.test(this.webhookSecret);
  }

  get configured() {
    return this.enabled && this.webhookEnabled;
  }

  assertConfigured() {
    if (!this.secretKey) throw new DomainError('stripe_not_configured', 503);
    if (!this.enabled) throw new DomainError('stripe_key_mode_mismatch', 503);
  }

  async request(path, { method = 'GET', body, idempotencyKey } = {}) {
    this.assertConfigured();
    let response;
    try {
      response = await this.fetchFn(`${API_BASE}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.secretKey}`,
          'stripe-version': STRIPE_API_VERSION,
          ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        },
        signal: AbortSignal.timeout(10_000),
        ...(body ? { body: stripeFormBody(body) } : {}),
      });
    } catch {
      throw new DomainError('stripe_request_failed', 502);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new DomainError('stripe_request_failed', 502);
      error.providerStatus = response.status;
      // Só o código público do erro; nunca mensagem/corpo que possa ecoar dados.
      error.providerCode = typeof data?.error?.code === 'string'
        ? data.error.code.slice(0, 80)
        : null;
      throw error;
    }
    return data;
  }

  async createCheckoutSession({ order, successUrl, cancelUrl, expiresAt, idempotencyKey }) {
    const metadata = { order_id: order.id, pretty_poison: 'ready_audio' };
    const data = await this.request('/v1/checkout/sessions', {
      method: 'POST',
      idempotencyKey,
      body: {
        mode: 'payment',
        // Na versão clover da API o valor é 'hosted'; 'hosted_page' só
        // existe a partir de 2026-03-25.dahlia (erro confirmado no teste).
        ui_mode: 'hosted',
        // Preço-base sempre BRL e sempre vindo do catálogo do servidor.
        // Adaptive Pricing, quando a conta for elegível e estiver ligado no
        // Dashboard, apresenta a moeda local sem converter no nosso código.
        // Se não for elegível, a Stripe apresenta o BRL original.
        adaptive_pricing: { enabled: true },
        // Cartão inclui Apple Pay/Google Pay quando aparelho e Dashboard
        // permitem; restringir evita Pix/boleto duplicados nesta opção.
        allowed_payment_method_types: ['card'],
        customer_email: order.customer.email,
        customer_creation: 'if_required',
        client_reference_id: order.id,
        metadata,
        payment_intent_data: {
          metadata,
          description: 'Pretty Poison — áudio digital',
        },
        // Com cupom, cada item leva sua parte proporcional do desconto,
        // para a soma da sessão bater com o total do pedido.
        line_items: (() => {
          const subtotal = order.items.reduce((sum, i) => sum + i.priceCents, 0);
          const pago = Number.isInteger(order.totalCents) ? order.totalCents : subtotal;
          let distribuido = 0;
          return order.items.map((item, indice) => {
            const parte = indice === order.items.length - 1
              ? pago - distribuido
              : (subtotal > 0 ? Math.round((item.priceCents * pago) / subtotal) : item.priceCents);
            distribuido += parte;
            return { item, parte };
          });
        })().map(({ item, parte }) => ({
          quantity: 1,
          price_data: {
            currency: 'brl',
            unit_amount: parte,
            product_data: {
              name: item.name,
              metadata: { product_id: item.productId },
            },
          },
        })),
        success_url: successUrl,
        cancel_url: cancelUrl,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
      },
    });
    return parseCheckoutSession(data);
  }

  async getCheckoutSession(sessionId) {
    const data = await this.request(
      `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    );
    return parseCheckoutSession(data);
  }

  async getPaymentIntent(paymentIntentId) {
    const data = await this.request(
      `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`,
    );
    return parsePaymentIntent(data);
  }

  async getCharge(chargeId) {
    const data = await this.request(`/v1/charges/${encodeURIComponent(chargeId)}`);
    return parseCharge(data);
  }

  async getDispute(disputeId) {
    const data = await this.request(`/v1/disputes/${encodeURIComponent(disputeId)}`);
    return parseDispute(data);
  }

  verifyWebhook({ rawBody, signatureHeader, now = Date.now() }) {
    if (!this.webhookEnabled) {
      throw new DomainError('stripe_webhook_secret_not_configured', 503);
    }
    const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''));
    const parts = String(signatureHeader || '').split(',').map((part) => {
      const [key, ...rest] = part.trim().split('=');
      return [key, rest.join('=')];
    });
    const timestamp = parts.find(([key]) => key === 't')?.[1];
    const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);
    const timestampSeconds = Number(timestamp);
    if (!timestamp || !signatures.length || !Number.isFinite(timestampSeconds)) {
      throw new DomainError('invalid_stripe_webhook_signature', 400);
    }
    if (Math.abs(now - timestampSeconds * 1000) > 5 * 60_000) {
      throw new DomainError('stale_stripe_webhook_signature', 400);
    }
    const expected = createHmac('sha256', this.webhookSecret)
      .update(`${timestamp}.`)
      .update(raw)
      .digest('hex');
    const expectedBuffer = Buffer.from(expected);
    const valid = signatures.some((signature) => {
      const candidate = Buffer.from(String(signature));
      return candidate.length === expectedBuffer.length
        && timingSafeEqual(candidate, expectedBuffer);
    });
    if (!valid) throw new DomainError('invalid_stripe_webhook_signature', 400);
    let event;
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new DomainError('invalid_stripe_webhook_json', 400);
    }
    if (!event || typeof event !== 'object' || Array.isArray(event)
        || typeof event.id !== 'string' || typeof event.type !== 'string') {
      throw new DomainError('invalid_stripe_webhook_event', 400);
    }
    return event;
  }
}

function idOf(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value.id === 'string') return value.id;
  return null;
}

export function parseCheckoutSession(data) {
  return {
    id: data?.id || null,
    object: data?.object || null,
    mode: data?.mode || null,
    status: data?.status || null,
    paymentStatus: data?.payment_status || null,
    amountTotal: Number.isInteger(data?.amount_total) ? data.amount_total : null,
    currency: data?.currency ? String(data.currency).toUpperCase() : null,
    clientReferenceId: data?.client_reference_id || null,
    metadata: data?.metadata || {},
    customerEmail: data?.customer_details?.email || data?.customer_email || null,
    paymentIntentId: idOf(data?.payment_intent),
    url: typeof data?.url === 'string' ? data.url : null,
    expiresAt: Number.isFinite(data?.expires_at)
      ? new Date(data.expires_at * 1000).toISOString()
      : null,
    presentmentAmount: Number.isInteger(data?.presentment_details?.presentment_amount)
      ? data.presentment_details.presentment_amount
      : null,
    presentmentCurrency: data?.presentment_details?.presentment_currency
      ? String(data.presentment_details.presentment_currency).toUpperCase()
      : null,
    livemode: Boolean(data?.livemode),
  };
}

export function parsePaymentIntent(data) {
  return {
    id: data?.id || null,
    status: data?.status || null,
    amount: Number.isInteger(data?.amount) ? data.amount : null,
    amountReceived: Number.isInteger(data?.amount_received) ? data.amount_received : null,
    currency: data?.currency ? String(data.currency).toUpperCase() : null,
    metadata: data?.metadata || {},
    latestChargeId: idOf(data?.latest_charge),
    presentmentAmount: Number.isInteger(data?.presentment_details?.presentment_amount)
      ? data.presentment_details.presentment_amount
      : null,
    presentmentCurrency: data?.presentment_details?.presentment_currency
      ? String(data.presentment_details.presentment_currency).toUpperCase()
      : null,
    livemode: Boolean(data?.livemode),
  };
}

export function parseCharge(data) {
  return {
    id: data?.id || null,
    status: data?.status || null,
    paid: Boolean(data?.paid),
    amount: Number.isInteger(data?.amount) ? data.amount : null,
    amountRefunded: Number.isInteger(data?.amount_refunded) ? data.amount_refunded : 0,
    refunded: Boolean(data?.refunded),
    disputed: Boolean(data?.disputed),
    currency: data?.currency ? String(data.currency).toUpperCase() : null,
    paymentIntentId: idOf(data?.payment_intent),
    metadata: data?.metadata || {},
    livemode: Boolean(data?.livemode),
  };
}

export function parseDispute(data) {
  return {
    id: data?.id || null,
    status: data?.status || null,
    amount: Number.isInteger(data?.amount) ? data.amount : null,
    currency: data?.currency ? String(data.currency).toUpperCase() : null,
    chargeId: idOf(data?.charge),
    paymentIntentId: idOf(data?.payment_intent),
    metadata: data?.metadata || {},
    livemode: Boolean(data?.livemode),
  };
}

export function createStripeAdapter(env = process.env, fetchFn = fetch) {
  return new StripePayment({
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    // Fora da Vercel (Netlify), APP_ENV=production cumpre o mesmo papel:
    // só chave live libera venda real.
    vercelEnv: env.VERCEL_ENV || (env.APP_ENV === 'production' ? 'production' : ''),
    fetchFn,
  });
}
