import assert from 'node:assert/strict';
import test from 'node:test';
import logoHandler from '../api/logo.png.js';
import { createEmailAdapter } from '../lib/email.js';
import { mercadoPagoWebhookHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40),
  downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5,
  pixExpirationMinutes: 30,
  seedTestProduct: false,
  maxFileBytes: 250 * 1024 * 1024,
};

function orderFixture() {
  return {
    id: 'ord_teste123',
    status: 'pending',
    customer: { name: 'Cliente <b>Teste</b>', email: 'Cliente@Exemplo.com' },
    items: [{
      productId: 'arquivo-teste',
      name: 'Áudio <script>alert(1)</script>',
      priceCents: 100,
      filePathname: 'products/segredo-nao-expor.mp3',
    }],
    totalCents: 100,
    currency: 'BRL',
    payment: { providerOrderId: 'provider-1', status: 'pending' },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    paidAt: null,
  };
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

test('Brevo recebe headers e corpo corretos sem expor pathname', async () => {
  let request;
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-de-teste',
    EMAIL_FROM: 'loja@exemplo.com',
    EMAIL_FROM_NAME: 'Pretty Poison',
    PUBLIC_BASE_URL: 'https://loja.exemplo',
  }, async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 201 };
  });

  const result = await adapter.sendOrderPaid({
    order: orderFixture(),
    downloadUrl: 'https://loja.exemplo/checkout.html?order=ord_teste123&token=abc',
    collectionUrl: 'https://loja.exemplo/colecao.html',
  });

  assert.deepEqual(result, { sent: true, status: 201 });
  assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['api-key'], 'chave-de-teste');
  assert.equal(request.options.headers.accept, 'application/json');
  assert.equal(request.options.headers['content-type'], 'application/json');
  assert.deepEqual(request.body.sender, { email: 'loja@exemplo.com', name: 'Pretty Poison' });
  assert.deepEqual(request.body.to, [{ email: 'cliente@exemplo.com', name: 'Cliente <b>Teste</b>' }]);
  assert.match(request.body.subject, /Pagamento confirmado/);
  assert.match(request.body.htmlContent, /Baixar meu áudio/);
  assert.match(request.body.htmlContent, /Seu Pix foi confirmado e seu acesso já está liberado!/);
  assert.match(request.body.htmlContent, /Muito obrigada pela sua compra/);
  assert.match(request.body.htmlContent, /<meta name="color-scheme" content="light only">/);
  assert.match(request.body.htmlContent, /<meta name="supported-color-schemes" content="light only">/);
  assert.match(request.body.htmlContent, /<img src="https:\/\/loja\.exemplo\/api\/logo\.png" width="84" height="80" alt="Pretty Poison"/);
  assert.match(request.body.htmlContent, /PRETTY POISON/);
  assert.match(request.body.htmlContent, /ÁUDIOS SUBLIMINARES/);
  assert.match(request.body.htmlContent, /Minha coleção/);
  assert.doesNotMatch(`${request.body.subject} ${request.body.htmlContent} ${request.body.textContent}`, /sua Minha coleção/i);
  assert.match(request.body.htmlContent, /&lt;script&gt;/);
  assert.doesNotMatch(request.body.htmlContent, /<script>/);
  assert.doesNotMatch(JSON.stringify(request.body), /segredo-nao-expor/);
});

test('sem configuração do Brevo não tenta enviar', async () => {
  let calls = 0;
  const adapter = createEmailAdapter({}, async () => {
    calls += 1;
    return { ok: true, status: 201 };
  });
  assert.equal(adapter.enabled, false);
  assert.deepEqual(await adapter.sendOrderPaid({
    order: orderFixture(),
    downloadUrl: 'https://loja.exemplo/checkout.html',
    collectionUrl: 'https://loja.exemplo/colecao.html',
  }), { sent: false, reason: 'email_not_configured' });
  assert.equal(calls, 0);
});

test('falha do Brevo é retornada sem lançar erro', async () => {
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-de-teste',
    EMAIL_FROM: 'loja@exemplo.com',
  }, async () => ({ ok: false, status: 503 }));
  assert.deepEqual(await adapter.sendOrderPaid({
    order: orderFixture(),
    downloadUrl: 'https://loja.exemplo/checkout.html',
    collectionUrl: 'https://loja.exemplo/colecao.html',
  }), { sent: false, reason: 'email_provider_error', status: 503 });
});

async function webhookContext(email) {
  const store = new MemoryStore();
  const order = orderFixture();
  await store.putJson(`system/orders/${order.id}.json`, order);
  await store.putJson('system/payment-index/provider-1.json', { orderId: order.id });
  return {
    store,
    order,
    ctx: {
      env: { PUBLIC_BASE_URL: 'https://loja.exemplo' },
      config,
      store,
      email,
      payment: {
        async verifyWebhook() { return { providerOrderId: 'provider-1' }; },
        async getOrder() {
          return {
            providerOrderId: 'provider-1',
            externalReference: order.id,
            totalCents: order.totalCents,
            currency: 'BRL',
            status: 'processed',
            statusDetail: 'accredited',
          };
        },
      },
    },
  };
}

function webhookRequest() {
  return {
    method: 'POST',
    headers: { host: 'loja.exemplo' },
    body: {},
    socket: { remoteAddress: '127.0.0.1' },
  };
}

test('webhook repetido envia e-mail uma única vez', async () => {
  let sends = 0;
  const { ctx, order, store } = await webhookContext({
    enabled: true,
    async sendOrderPaid({ downloadUrl, collectionUrl }) {
      sends += 1;
      assert.match(downloadUrl, /^https:\/\/loja\.exemplo\/checkout\.html\?order=/);
      assert.equal(collectionUrl, 'https://loja.exemplo/colecao.html');
      return { sent: true, status: 201 };
    },
  });

  const first = mockResponse();
  await mercadoPagoWebhookHandler(webhookRequest(), first, ctx);
  const second = mockResponse();
  await mercadoPagoWebhookHandler(webhookRequest(), second, ctx);

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(sends, 1);
  const stored = await store.getJson(`system/orders/${order.id}.json`);
  assert.equal(stored.status, 'paid');
  assert.ok(stored.emailSentAt);
});

test('falha de e-mail não bloqueia pagamento nem download', async () => {
  const { ctx, order, store } = await webhookContext({
    enabled: true,
    async sendOrderPaid() {
      return { sent: false, reason: 'email_provider_error', status: 503 };
    },
  });

  const res = mockResponse();
  await mercadoPagoWebhookHandler(webhookRequest(), res, ctx);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true, status: 'paid' });
  const stored = await store.getJson(`system/orders/${order.id}.json`);
  assert.equal(stored.status, 'paid');
  assert.equal(stored.emailSentAt, undefined);
});

test('rota pública da logo entrega PNG leve com cache', () => {
  const res = mockResponse();
  logoHandler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  assert.match(res.headers['cache-control'], /immutable/);
  assert.ok(Buffer.isBuffer(res.body));
  assert.deepEqual([...res.body.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(res.body.length < 10_000);
});

test('e-mail de compra em inglês e espanhol com botão de baixar e mesma estética', async () => {
  for (const [language, subject, button, tagline] of [
    ['en', /Payment confirmed/, /Download my audio/, /SUBLIMINAL AUDIOS/],
    ['es', /Pago confirmado/, /Descargar mi audio/, /AUDIOS SUBLIMINALES/],
  ]) {
    let request;
    const adapter = createEmailAdapter({
      BREVO_API_KEY: 'chave-de-teste',
      EMAIL_FROM: 'loja@exemplo.com',
      PUBLIC_BASE_URL: 'https://loja.exemplo',
    }, async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return { ok: true, status: 201 };
    });
    const order = { ...orderFixture(), language, paymentMethod: 'stripe', payment: { provider: 'stripe' } };
    const result = await adapter.sendOrderPaid({
      order,
      downloadUrl: 'https://loja.exemplo/checkout.html?order=ord_teste123&token=abc',
      collectionUrl: 'https://loja.exemplo/colecao.html',
    });
    assert.deepEqual(result, { sent: true, status: 201 });
    assert.match(request.body.subject, subject);
    assert.match(request.body.htmlContent, button);
    assert.match(request.body.htmlContent, tagline);
    assert.match(request.body.htmlContent, /checkout\.html\?order=ord_teste123/);
    assert.match(request.body.textContent, button);
    // Mesma estética/trava de cores do modelo em português.
    assert.match(request.body.htmlContent, /<meta name="color-scheme" content="light only">/);
    assert.match(request.body.htmlContent, /PRETTY POISON/);
    assert.doesNotMatch(request.body.htmlContent, /Baixar meu áudio/);
  }
  // Sem idioma gravado, compra Stripe cai em inglês.
  let request;
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-de-teste', EMAIL_FROM: 'loja@exemplo.com',
  }, async (url, options) => {
    request = { body: JSON.parse(options.body) };
    return { ok: true, status: 201 };
  });
  await adapter.sendOrderPaid({
    order: { ...orderFixture(), payment: { provider: 'stripe' } },
    downloadUrl: 'https://loja.exemplo/checkout.html',
    collectionUrl: 'https://loja.exemplo/colecao.html',
  });
  assert.match(request.body.subject, /Payment confirmed/);
});
