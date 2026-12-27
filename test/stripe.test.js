import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  confirmEmailVerification, createCheckout, createDownloadLinks,
  listCustomerCollection, registerAccount,
} from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';
import { StripePayment, stripeFormBody } from '../lib/stripe.js';
import {
  checkoutHandler, orderHandler, productsHandler, stripeWebhookHandler,
} from '../lib/handlers.js';

const config = {
  tokenSecret: 'x'.repeat(40),
  downloadTtlMs: 48 * 3600_000,
  signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 2,
  pixExpirationMinutes: 30,
  stripeExpirationMinutes: 60,
  seedTestProduct: false,
  maxFileBytes: 250 * 1024 * 1024,
};

const pixPayment = {
  async createPixOrder({ order }) {
    return {
      providerOrderId: `provider-${order.id}`,
      providerPaymentId: `payment-${order.id}`,
      status: 'pending',
      qrCode: 'pix-teste',
    };
  },
};

async function seedProduct(store) {
  await store.putJson('system/catalog.json', {
    version: 1,
    products: [{
      id: 'arquivo-teste',
      kind: 'ready',
      name: 'Arquivo de teste',
      description: 'Descrição de teste',
      benefits: [],
      usage: '',
      priceCents: 2990,
      active: true,
      file: {
        pathname: 'products/arquivo-teste.mov',
        contentType: 'video/quicktime',
        sizeBytes: 123,
      },
    }],
  });
}

class FakeStripe extends StripePayment {
  constructor() {
    super({
      secretKey: 'rk_test_fake',
      webhookSecret: 'whsec_fake',
      vercelEnv: 'preview',
    });
    this.createCalls = [];
    this.sessionState = 'open';
    this.paymentStatus = 'unpaid';
    this.intentStatus = 'requires_payment_method';
    this.chargeRefunded = false;
    this.amountRefunded = 0;
    this.chargeDisputed = false;
    this.disputeStatus = 'needs_response';
    this.orderId = null;
  }

  async createCheckoutSession(args) {
    this.createCalls.push(args);
    this.orderId = args.order.id;
    return this.session();
  }

  session() {
    return {
      id: 'cs_test_123',
      mode: 'payment',
      status: this.sessionState,
      paymentStatus: this.paymentStatus,
      amountTotal: 2990,
      currency: 'BRL',
      clientReferenceId: this.orderId,
      metadata: { order_id: this.orderId },
      customerEmail: 'cliente@exemplo.com',
      paymentIntentId: 'pi_test_123',
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      presentmentAmount: 525,
      presentmentCurrency: 'USD',
      livemode: false,
    };
  }

  async getCheckoutSession() { return this.session(); }

  async getPaymentIntent() {
    return {
      id: 'pi_test_123',
      status: this.intentStatus,
      amount: 2990,
      amountReceived: this.intentStatus === 'succeeded' ? 2990 : 0,
      currency: 'BRL',
      metadata: { order_id: this.orderId },
      latestChargeId: 'ch_test_123',
      presentmentAmount: 525,
      presentmentCurrency: 'USD',
      livemode: false,
    };
  }

  async getCharge() {
    return {
      id: 'ch_test_123',
      status: 'succeeded',
      paid: true,
      amount: 2990,
      amountRefunded: this.amountRefunded,
      refunded: this.chargeRefunded,
      disputed: this.chargeDisputed,
      currency: 'BRL',
      paymentIntentId: 'pi_test_123',
      metadata: { order_id: this.orderId },
      livemode: false,
    };
  }

  async getDispute() {
    return {
      id: 'dp_test_123',
      status: this.disputeStatus,
      amount: 2990,
      currency: 'BRL',
      chargeId: 'ch_test_123',
      paymentIntentId: 'pi_test_123',
      metadata: {},
      livemode: false,
    };
  }

  markPaid() {
    this.sessionState = 'complete';
    this.paymentStatus = 'paid';
    this.intentStatus = 'succeeded';
  }
}

function mockResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

function signedEvent(event, secret = 'whsec_fake') {
  const rawBody = Buffer.from(JSON.stringify(event));
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return {
    method: 'POST',
    url: '/api/webhooks/stripe',
    headers: {
      host: 'loja.exemplo',
      'stripe-signature': `t=${timestamp},v1=${signature}`,
    },
    body: rawBody,
    socket: { remoteAddress: '127.0.0.1' },
  };
}

async function createStripeOrder(store, stripe, idempotencyKey = 'stripe-teste-1') {
  return createCheckout({
    store,
    payment: pixPayment,
    stripe,
    config,
    customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
    itemIds: ['arquivo-teste'],
    paymentMethod: 'stripe',
    publicBaseUrl: 'https://loja.exemplo',
    idempotencyKey,
  });
}

test('sessão Stripe usa preço BRL do servidor e itens dinâmicos', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const stripe = new FakeStripe();
  const { order } = await createStripeOrder(store, stripe);
  assert.equal(order.status, 'pending');
  assert.equal(order.totalCents, 2990);
  assert.equal(order.payment.provider, 'stripe');
  assert.equal(order.payment.presentmentCurrency, 'USD');
  assert.equal(stripe.createCalls.length, 1);
  assert.match(stripe.createCalls[0].successUrl, /stripe=return/);
  assert.doesNotMatch(stripe.createCalls[0].successUrl, /token=/);

  const reused = await createStripeOrder(store, stripe);
  assert.equal(reused.order.id, order.id);
  assert.equal(stripe.createCalls.length, 1);

  let requestBody = '';
  let requestHeaders = {};
  const real = new StripePayment({
    secretKey: 'rk_test_fake',
    webhookSecret: 'whsec_fake',
    vercelEnv: 'preview',
    fetchFn: async (_url, options) => {
      requestBody = options.body.toString();
      requestHeaders = options.headers;
      return {
        ok: true,
        async json() {
          return {
            id: 'cs_test_123', mode: 'payment', status: 'open',
            payment_status: 'unpaid', amount_total: 2990, currency: 'brl',
            client_reference_id: order.id, metadata: { order_id: order.id },
            url: 'https://checkout.stripe.com/c/pay/cs_test_123',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          };
        },
      };
    },
  });
  await real.createCheckoutSession({
    order,
    successUrl: 'https://loja.exemplo/checkout.html?order=1',
    cancelUrl: 'https://loja.exemplo/checkout.html?order=1&stripe=cancelled',
    expiresAt: new Date(Date.now() + 3600_000),
    idempotencyKey: 'pretty-poison-teste',
  });
  const form = new URLSearchParams(requestBody);
  assert.equal(form.get('mode'), 'payment');
  assert.equal(form.get('ui_mode'), 'hosted');
  assert.equal(form.get('adaptive_pricing[enabled]'), 'true');
  assert.equal(form.get('allowed_payment_method_types[0]'), 'card');
  assert.equal(form.get('line_items[0][price_data][currency]'), 'brl');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '2990');
  assert.equal(form.get('line_items[0][price_data][product_data][name]'), 'Arquivo de teste');
  assert.equal(form.get('metadata[order_id]'), order.id);
  assert.equal(form.get('payment_intent_data[metadata][order_id]'), order.id);
  assert.equal(requestHeaders['idempotency-key'], 'pretty-poison-teste');
  assert.equal(
    stripeFormBody({ a: [{ b: true }] }).toString(),
    'a%5B0%5D%5Bb%5D=true',
  );
});

test('sem configuração Stripe fica indisponível e Pix continua', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const missing = new StripePayment({ vercelEnv: 'preview' });
  assert.equal(missing.enabled, false);
  await assert.rejects(
    createCheckout({
      store, payment: pixPayment, stripe: missing, config,
      customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
      itemIds: ['arquivo-teste'], paymentMethod: 'stripe',
      publicBaseUrl: 'https://loja.exemplo', idempotencyKey: 'sem-stripe-1',
    }),
    /stripe_not_configured/,
  );
  const liveInPreview = new StripePayment({
    secretKey: 'rk_live_fake', webhookSecret: 'whsec_fake', vercelEnv: 'preview',
  });
  assert.equal(liveInPreview.enabled, false);
  const restrictedTest = new StripePayment({
    secretKey: 'rk_test_fake', webhookSecret: 'whsec_fake', vercelEnv: 'preview',
  });
  assert.equal(restrictedTest.enabled, true);

  const { order } = await createCheckout({
    store, payment: pixPayment, stripe: missing, config,
    customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
    itemIds: ['arquivo-teste'], idempotencyKey: 'pix-sem-stripe-1',
  });
  assert.equal(order.payment.provider, 'mercado_pago');

  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config, store, payment: pixPayment, stripe: missing,
    email: { enabled: false },
  };
  const productsRes = mockResponse();
  await productsHandler({ method: 'GET', headers: {} }, productsRes, ctx);
  assert.equal(JSON.parse(productsRes.body).stripeEnabled, false);

  const checkoutRes = mockResponse();
  await checkoutHandler({
    method: 'POST',
    headers: { host: 'loja.exemplo', 'idempotency-key': 'handler-sem-stripe' },
    body: {
      itemIds: ['arquivo-teste'], paymentMethod: 'stripe',
      customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
    },
    socket: { remoteAddress: '127.0.0.1' },
  }, checkoutRes, ctx);
  assert.equal(checkoutRes.statusCode, 503);
  assert.deepEqual(JSON.parse(checkoutRes.body), { error: 'stripe_not_configured' });
});

test('retorno success sem confirmação não libera; reconsulta paga libera', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const stripe = new FakeStripe();
  const { order, accessToken } = await createStripeOrder(store, stripe, 'stripe-return-1');
  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config, store, payment: pixPayment, stripe, email: { enabled: false },
  };
  const pendingRes = mockResponse();
  await orderHandler({
    method: 'POST',
    url: `/api/orders/${order.id}?stripe=return`,
    headers: { host: 'loja.exemplo' },
    body: { accessToken },
    socket: { remoteAddress: '127.0.0.1' },
  }, pendingRes, ctx, order.id);
  assert.equal(JSON.parse(pendingRes.body).order.status, 'pending');
  await assert.rejects(
    createDownloadLinks({ store, config, orderId: order.id, accessToken }),
    /order_not_paid/,
  );

  stripe.markPaid();
  const paidRes = mockResponse();
  await orderHandler({
    method: 'POST',
    url: `/api/orders/${order.id}?stripe=return`,
    headers: { host: 'loja.exemplo' },
    body: { accessToken },
    socket: { remoteAddress: '127.0.0.1' },
  }, paidRes, ctx, order.id);
  assert.equal(JSON.parse(paidRes.body).order.status, 'paid');
  const links = await createDownloadLinks({ store, config, orderId: order.id, accessToken });
  assert.equal(links.length, 1);
  assert.equal(links[0].maxDownloads, 2);
});

test('webhook válido libera uma vez, duplicado ignora e inválido recusa', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const stripe = new FakeStripe();
  const { order, accessToken } = await createStripeOrder(store, stripe, 'stripe-webhook-1');
  let emails = 0;
  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config, store, payment: pixPayment, stripe,
    email: {
      enabled: true,
      async sendOrderPaid({ order: paidOrder }) {
        emails += 1;
        assert.equal(paidOrder.payment.provider, 'stripe');
        return { sent: true };
      },
    },
  };
  const event = {
    id: 'evt_test_paid',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_123', metadata: { order_id: order.id } } },
  };

  const invalidRes = mockResponse();
  await stripeWebhookHandler(signedEvent(event, 'whsec_errado'), invalidRes, ctx);
  assert.equal(invalidRes.statusCode, 400);
  assert.equal((await store.getJson(`system/orders/${order.id}.json`)).status, 'pending');
  assert.equal(emails, 0);

  stripe.markPaid();
  const okRes = mockResponse();
  await stripeWebhookHandler(signedEvent(event), okRes, ctx);
  assert.equal(okRes.statusCode, 200);
  assert.equal(JSON.parse(okRes.body).status, 'paid');
  assert.equal(emails, 1);

  const duplicateRes = mockResponse();
  await stripeWebhookHandler(signedEvent(event), duplicateRes, ctx);
  assert.equal(JSON.parse(duplicateRes.body).duplicate, true);
  assert.equal(emails, 1);

  const { verificationToken } = await registerAccount({
    store, config, name: 'Cliente', email: 'cliente@exemplo.com',
    password: 'senha-segura',
  });
  const { account } = await confirmEmailVerification({ store, token: verificationToken });
  const collection = await listCustomerCollection({ store, account });
  assert.equal(collection.length, 1);
  assert.equal(collection[0].orderId, order.id);
  const links = await createDownloadLinks({ store, config, orderId: order.id, accessToken });
  assert.equal(links[0].remainingDownloads, 2);
});

test('expiração, cancelamento e falha assíncrona não liberam', async () => {
  for (const [name, setup, eventType] of [
    ['expired', (stripe) => { stripe.sessionState = 'expired'; }, 'checkout.session.expired'],
    ['cancelled', (stripe) => {
      stripe.sessionState = 'complete';
      stripe.intentStatus = 'canceled';
    }, 'payment_intent.canceled'],
    ['async-failed', (stripe) => { stripe.sessionState = 'complete'; },
      'checkout.session.async_payment_failed'],
  ]) {
    const store = new MemoryStore();
    await seedProduct(store);
    const stripe = new FakeStripe();
    const { order, accessToken } = await createStripeOrder(
      store, stripe, `stripe-${name}-1`,
    );
    setup(stripe);
    const ctx = {
      env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
      config, store, payment: pixPayment, stripe, email: { enabled: false },
    };
    const res = mockResponse();
    await stripeWebhookHandler(signedEvent({
      id: `evt_${name}`,
      type: eventType,
      data: { object: { id: 'cs_test_123', metadata: { order_id: order.id } } },
    }), res, ctx);
    assert.equal(res.statusCode, 200, name);
    assert.notEqual(JSON.parse(res.body).status, 'paid', name);
    await assert.rejects(
      createDownloadLinks({ store, config, orderId: order.id, accessToken }),
      /order_not_paid/,
    );
  }
});

test('reembolso total e disputa bloqueiam; disputa ganha restaura', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const stripe = new FakeStripe();
  const { order, accessToken } = await createStripeOrder(store, stripe, 'stripe-dispute-1');
  stripe.markPaid();
  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config, store, payment: pixPayment, stripe, email: { enabled: false },
  };
  await stripeWebhookHandler(signedEvent({
    id: 'evt_paid_dispute',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_123', metadata: { order_id: order.id } } },
  }), mockResponse(), ctx);
  assert.equal((await store.getJson(`system/orders/${order.id}.json`)).status, 'paid');

  stripe.chargeDisputed = true;
  stripe.disputeStatus = 'needs_response';
  const disputeRes = mockResponse();
  await stripeWebhookHandler(signedEvent({
    id: 'evt_dispute_created',
    type: 'charge.dispute.created',
    data: {
      object: {
        id: 'dp_test_123', charge: 'ch_test_123', payment_intent: 'pi_test_123',
      },
    },
  }), disputeRes, ctx);
  assert.equal(JSON.parse(disputeRes.body).status, 'disputed');
  await assert.rejects(
    createDownloadLinks({ store, config, orderId: order.id, accessToken }),
    /order_not_paid/,
  );

  stripe.chargeDisputed = false;
  stripe.disputeStatus = 'won';
  const wonRes = mockResponse();
  await stripeWebhookHandler(signedEvent({
    id: 'evt_dispute_won',
    type: 'charge.dispute.closed',
    data: {
      object: {
        id: 'dp_test_123', charge: 'ch_test_123', payment_intent: 'pi_test_123',
      },
    },
  }), wonRes, ctx);
  assert.equal(JSON.parse(wonRes.body).status, 'paid');

  stripe.chargeRefunded = true;
  stripe.amountRefunded = 2990;
  const refundRes = mockResponse();
  await stripeWebhookHandler(signedEvent({
    id: 'evt_refunded',
    type: 'charge.refunded',
    data: {
      object: {
        id: 'ch_test_123', payment_intent: 'pi_test_123',
        metadata: { order_id: order.id },
      },
    },
  }), refundRes, ctx);
  assert.equal(JSON.parse(refundRes.body).status, 'refunded');
  await assert.rejects(
    createDownloadLinks({ store, config, orderId: order.id, accessToken }),
    /order_not_paid/,
  );
});

test('página Comprar não mostra checkout nem pede WhatsApp', async () => {
  const html = await readFile(new URL('../checkout.html', import.meta.url), 'utf8');
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  assert.doesNotMatch(visible, /checkout/i);
  assert.doesNotMatch(html, /whatsapp/i);
  assert.match(visible, /Pay by card · Outside Brazil/);
  assert.match(visible, /Gerar Pix/);
});
