import assert from 'node:assert/strict';
import test from 'node:test';
import logoHandler from '../api/logo.png.js';
import { createEmailAdapter } from '../lib/email.js';
import { checkoutHandler, mercadoPagoWebhookHandler } from '../lib/handlers.js';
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
  assert.match(request.body.htmlContent, /<img src="https:\/\/loja\.exemplo\/api\/logo\.png" width="78" height="74" alt="Pretty Poison"/);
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


test('e-mail do Pix gerado tem valor, produtos, 3 passos e copia e cola nos 3 idiomas', async () => {
  for (const [language, subject, lead, pay, step] of [
    ['pt', /Pague com Pix/, /Faça o pagamento a Pretty Poison/, /Pague R\$\s?10,00/, /Abra o aplicativo do seu banco/],
    ['en', /Pay with Pix/, /Make your payment to Pretty Poison/, /Pay R\$\s?10\.00/, /Open your bank or payments app/],
    ['es', /Paga con Pix/, /Haz tu pago a Pretty Poison/, /Paga 10,00/, /Abre la aplicación de tu banco/],
  ]) {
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
    const order = {
      ...orderFixture(),
      language,
      paymentMethod: 'pix',
      totalCents: 1000,
      payment: {
        provider: 'mercado_pago', status: 'pending',
        qrCode: '000201-codigo-pix-de-teste',
        // Simula o PNG do Mercado Pago: não pode ir ao Brevo como .gif.
        qrCodeBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'),
        expiresAt: '2026-12-27T23:30:00.000Z',
      },
    };
    const result = await adapter.sendPixCreated({
      order,
      checkoutUrl: 'https://loja.exemplo/checkout.html?order=ord_teste123&token=abc',
    });
    assert.deepEqual(result, { sent: true, status: 201 });
    assert.deepEqual(request.body.sender, { email: 'loja@exemplo.com', name: 'Pretty Poison' });
    assert.match(request.body.subject, subject);
    assert.match(request.body.htmlContent, lead);
    assert.match(request.body.htmlContent, pay);
    assert.match(request.body.htmlContent, step);
    assert.match(request.body.htmlContent, /000201-codigo-pix-de-teste/);
    assert.match(request.body.textContent, /000201-codigo-pix-de-teste/);
    assert.equal(request.body.attachment[0].name, 'qr-pix.gif');
    assert.match(request.body.htmlContent, /cid:qr-pix\.gif/);
    assert.equal(Buffer.from(request.body.attachment[0].content, 'base64').subarray(0, 3).toString(), 'GIF');
    assert.match(request.body.htmlContent, /&lt;script&gt;/);
    assert.doesNotMatch(request.body.htmlContent, /<script>/);
    assert.match(request.body.htmlContent, /<meta name="color-scheme" content="light only">/);
    assert.doesNotMatch(JSON.stringify(request.body), /segredo-nao-expor/);
    assert.doesNotMatch(JSON.stringify(request.body), /Elfka|Cherry Cafe/i);
  }
});

test('checkout Pix envia o e-mail uma vez e falha de e-mail não bloqueia', async () => {
  async function cenario(email) {
    const store = new MemoryStore();
    await store.putJson('system/catalog.json', {
      version: 1,
      products: [{
        id: 'banho', kind: 'ready', name: 'Banho de Vênus', priceCents: 1000,
        active: true,
        file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 10 },
      }],
    });
    return {
      store,
      ctx: {
        env: { PUBLIC_BASE_URL: 'https://loja.exemplo' },
        config,
        store,
        email,
        stripe: null,
        payment: {
          async createPixOrder() {
            return {
              providerOrderId: 'mp_pix_email', providerPaymentId: 'pay_pix_email',
              status: 'pending', qrCode: '000201-codigo-pix-de-teste',
              qrCodeBase64: '', ticketUrl: null,
              expiresAt: '2026-12-27T23:30:00.000Z',
            };
          },
        },
      },
    };
  }
  const pedido = () => ({
    method: 'POST',
    url: '/api/checkout',
    headers: { host: 'loja.exemplo', 'idempotency-key': 'pix-email-teste-1' },
    socket: { remoteAddress: '203.0.113.10' },
    body: {
      customer: { name: 'Cliente Teste', email: 'cliente@exemplo.com' },
      itemIds: ['banho'], paymentMethod: 'pix', language: 'pt',
    },
  });

  let sends = 0;
  const ok = await cenario({
    enabled: true,
    async sendPixCreated({ order, checkoutUrl }) {
      sends += 1;
      assert.equal(order.customer.email, 'cliente@exemplo.com');
      assert.equal(order.payment.qrCode, '000201-codigo-pix-de-teste');
      assert.match(checkoutUrl, /^https:\/\/loja\.exemplo\/checkout\.html\?order=/);
      return { sent: true, status: 201 };
    },
  });
  const first = mockResponse();
  await checkoutHandler(pedido(), first, ok.ctx);
  const second = mockResponse();
  await checkoutHandler(pedido(), second, ok.ctx);
  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.equal(sends, 1);
  const orderId = JSON.parse(first.body).order.id;
  assert.ok((await ok.store.getJson(`system/orders/${orderId}.json`)).pixEmailSentAt);

  let tentativas = 0;
  const falha = await cenario({
    enabled: true,
    async sendPixCreated() {
      tentativas += 1;
      return tentativas === 1
        ? { sent: false, reason: 'email_provider_error', status: 503 }
        : { sent: true, status: 201 };
    },
  });
  const res = mockResponse();
  await checkoutHandler(pedido(), res, falha.ctx);
  assert.equal(res.statusCode, 201);
  assert.match(JSON.parse(res.body).order.pix.qrCode, /codigo-pix-de-teste/);
  // Repetir o mesmo checkout reutiliza o pedido, mas tenta o e-mail de novo
  // porque a primeira tentativa falhou e não deixou pixEmailSentAt.
  const retry = mockResponse();
  await checkoutHandler(pedido(), retry, falha.ctx);
  assert.equal(retry.statusCode, 201);
  assert.equal(tentativas, 2);
});


test('se o Brevo recusar o anexo do QR, reenvia uma vez com copia e cola', async () => {
  const requests = [];
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-de-teste',
    EMAIL_FROM: 'loja@exemplo.com',
    EMAIL_FROM_NAME: 'Pretty Poison',
    PUBLIC_BASE_URL: 'https://loja.exemplo',
  }, async (url, options) => {
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) {
      return { ok: false, status: 400, json: async () => ({ code: 'invalid_parameter' }) };
    }
    return { ok: true, status: 201 };
  });
  const result = await adapter.sendPixCreated({
    order: {
      ...orderFixture(), language: 'pt', paymentMethod: 'pix', totalCents: 1000,
      payment: { provider: 'mercado_pago', status: 'pending', qrCode: '000201-codigo-pix-de-teste' },
    },
    checkoutUrl: 'https://loja.exemplo/checkout.html?order=ord_teste123',
  });
  assert.deepEqual(result, { sent: true, status: 201 });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].attachment[0].name, 'qr-pix.gif');
  assert.equal(requests[1].attachment, undefined);
  assert.doesNotMatch(requests[1].htmlContent, /cid:qr-pix\.gif/);
  assert.match(requests[1].htmlContent, /000201-codigo-pix-de-teste/);
});
