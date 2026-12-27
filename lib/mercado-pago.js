import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from './domain.js';

const API_BASE = 'https://api.mercadopago.com';

export function centsToAmount(cents) {
  return (cents / 100).toFixed(2);
}
export function amountToCents(amount) {
  if (amount == null) return null;
  const n = Number(amount);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class MercadoPagoPayment {
  constructor({ accessToken, webhookSecret, testApro = false, fetchFn = fetch, storePayerEmail = '' } = {}) {
    this.accessToken = accessToken || '';
    this.webhookSecret = webhookSecret || '';
    this.testApro = testApro;
    this.fetchFn = fetchFn;
    // E-mail controlado pela loja usado como payer.email: assim o aviso
    // "Pague com Pix" do Mercado Pago cai na caixa da loja, e a cliente
    // recebe só o e-mail da Pretty Poison. Se o MP recusar (ex.: e-mail
    // igual ao da conta recebedora), cai para o e-mail real da cliente.
    const candidato = String(storePayerEmail || '').trim().toLowerCase();
    this.storePayerEmail = EMAIL_RE.test(candidato) ? candidato : '';
  }

  async request(path, { method = 'GET', body, idempotencyKey } = {}) {
    if (!this.accessToken) throw new DomainError('mercado_pago_not_configured', 503);
    const response = await this.fetchFn(`${API_BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        'content-type': 'application/json',
        ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}),
      },
      signal: AbortSignal.timeout(10_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new DomainError('mercado_pago_request_failed', 502);
      error.providerStatus = response.status;
      throw error;
    }
    return data;
  }

  async createPixOrder({ order, idempotencyKey }) {
    const amount = centsToAmount(order.totalCents);
    const firstName = this.testApro
      ? 'APRO'
      : (order.customer.name.split(/\s+/)[0] || 'Cliente');
    const customerEmail = String(order.customer.email || '').trim().toLowerCase();
    const tentar = async (payerEmail, chave) => {
      const data = await this.request('/v1/orders', {
        method: 'POST',
        idempotencyKey: chave,
        body: {
          type: 'online',
          processing_mode: 'automatic',
          external_reference: order.id,
          total_amount: amount,
          payer: { email: payerEmail, first_name: firstName },
          transactions: {
            payments: [{
              amount,
              payment_method: { id: 'pix', type: 'bank_transfer' },
            }],
          },
        },
      });
      return parseOrder(data);
    };
    if (this.storePayerEmail && this.storePayerEmail !== customerEmail) {
      try {
        const pix = await tentar(this.storePayerEmail, idempotencyKey);
        return { ...pix, payerEmailSource: 'store' };
      } catch (error) {
        // Só repete com o e-mail da cliente se o MP RECUSOU a criação
        // (4xx). Erro de rede/5xx pode ter criado a order: não duplica.
        const status = error?.providerStatus;
        if (!(status >= 400 && status < 500)) throw error;
        const pix = await tentar(customerEmail, `${idempotencyKey}-fallback`);
        return { ...pix, payerEmailSource: 'customer_fallback' };
      }
    }
    const pix = await tentar(customerEmail, idempotencyKey);
    return { ...pix, payerEmailSource: 'customer' };
  }

  async getOrder(providerOrderId) {
    const data = await this.request(`/v1/orders/${encodeURIComponent(providerOrderId)}`);
    return parseOrder(data);
  }

  async verifyWebhook({ req, body }) {
    if (!this.webhookSecret) throw new DomainError('webhook_secret_not_configured', 503);
    const url = new URL(req.url, 'https://local.invalid');
    const dataId = url.searchParams.get('data.id') || body?.data?.id || '';
    const requestId = req.headers?.['x-request-id'] || req.headers?.['X-Request-Id'] || '';
    const signature = req.headers?.['x-signature'] || req.headers?.['X-Signature'] || '';
    const parts = Object.fromEntries(
      String(signature).split(',').map((part) => {
        const [k, ...rest] = part.trim().split('=');
        return [k, rest.join('=')];
      }),
    );
    if (!parts.ts || !parts.v1) throw new DomainError('invalid_webhook_signature', 401);
    const tsNumber = Number(parts.ts);
    const tsMs = tsNumber < 1e12 ? tsNumber * 1000 : tsNumber;
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 15 * 60_000) {
      throw new DomainError('stale_webhook_signature', 401);
    }
    let manifest = '';
    if (dataId) manifest += `id:${String(dataId).toLowerCase()};`;
    if (requestId) manifest += `request-id:${requestId};`;
    manifest += `ts:${parts.ts};`;
    const expected = createHmac('sha256', this.webhookSecret).update(manifest).digest('hex');
    const a = Buffer.from(String(parts.v1));
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new DomainError('invalid_webhook_signature', 401);
    }
    return {
      providerOrderId: dataId || null,
      externalReference: body?.data?.external_reference || null,
      type: body?.type || url.searchParams.get('type') || null,
      action: body?.action || null,
    };
  }
}

export function parseOrder(data) {
  const payment = data?.transactions?.payments?.[0] || {};
  const method = payment.payment_method || {};
  return {
    providerOrderId: data?.id || null,
    providerPaymentId: payment.id || null,
    status: data?.status || 'pending',
    statusDetail: data?.status_detail || null,
    currency: data?.currency || data?.currency_id || null,
    paymentStatus: payment.status || null,
    paymentStatusDetail: payment.status_detail || null,
    externalReference: data?.external_reference || null,
    totalCents: amountToCents(data?.total_amount),
    qrCode: method.qr_code || null,
    qrCodeBase64: method.qr_code_base64 || null,
    ticketUrl: method.ticket_url || null,
    expiresAt: payment.date_of_expiration || null,
  };
}

// Pagamento falso apenas para desenvolvimento/teste local sem credenciais.
export class FakePayment {
  constructor() { this.orders = new Map(); }
  async createPixOrder({ order }) {
    const providerOrderId = `ORD-FAKE-${order.id}`;
    this.orders.set(providerOrderId, {
      providerOrderId, status: 'action_required', statusDetail: 'waiting_transfer',
      externalReference: order.id, totalCents: order.totalCents,
    });
    return {
      providerOrderId, providerPaymentId: `PAY-FAKE-${order.id}`,
      status: 'action_required', statusDetail: 'waiting_transfer',
      qrCode: '000201-pix-falso-apenas-para-teste-local',
      qrCodeBase64: null, ticketUrl: null,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    };
  }
  async getOrder(providerOrderId) {
    const order = this.orders.get(providerOrderId);
    if (!order) throw new DomainError('provider_order_not_found', 404);
    // Em dev local, a segunda consulta aprova para exercitar a liberação.
    if (order.status === 'action_required') {
      order.status = 'processed'; order.statusDetail = 'accredited';
    }
    return { ...order };
  }
  async verifyWebhook({ body }) {
    return {
      providerOrderId: body?.data?.id || null,
      externalReference: body?.data?.external_reference || null,
      type: body?.type || null,
    };
  }
}

export function createPaymentAdapter(env = process.env) {
  if (env.PAYMENT_DRIVER === 'fake') {
    if (env.VERCEL_ENV === 'production') throw new Error('fake_payment_in_production');
    return new FakePayment();
  }
  if (env.VERCEL_ENV === 'production' && env.MERCADO_PAGO_TEST_APRO === 'true') {
    throw new Error('test_apro_in_production');
  }
  return new MercadoPagoPayment({
    accessToken: env.MERCADO_PAGO_ACCESS_TOKEN,
    webhookSecret: env.MERCADO_PAGO_WEBHOOK_SECRET,
    testApro: env.MERCADO_PAGO_TEST_APRO === 'true',
    storePayerEmail: env.MERCADO_PAGO_PAYER_EMAIL || env.EMAIL_FROM || '',
  });
}
