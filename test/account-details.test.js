import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyProviderStatus, confirmEmailVerification, createCheckout,
  createCollectionDownload, getAccountFromSession, listCustomerCollection,
  listPublicProducts, loginAccount, registerAccount, upsertProduct,
} from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';
import { accountLoginHandler, checkoutHandler } from '../lib/handlers.js';

const config = {
  tokenSecret: 'x'.repeat(40),
  downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5,
  pixExpirationMinutes: 30,
  seedTestProduct: false,
  maxFileBytes: 250 * 1024 * 1024,
};

const payment = {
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
      benefits: ['Benefício um', 'Benefício dois'],
      usage: 'Ouça com fones.',
      priceCents: 100,
      active: true,
      file: {
        pathname: 'products/arquivo-teste.mov',
        contentType: 'video/quicktime',
        sizeBytes: 123,
      },
    }],
  });
}

test('produto público expõe benefícios e como ouvir sem pathname', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const [product] = await listPublicProducts(store, config);
  assert.deepEqual(product.benefits, ['Benefício um', 'Benefício dois']);
  assert.equal(product.usage, 'Ouça com fones.');
  assert.equal('file' in product, false);
});

test('admin aceita benefícios um por linha e modo de uso', async () => {
  const store = new MemoryStore({
    __files: {
      'products/novo-audio.mp3': { bytes: Buffer.alloc(123), contentType: 'audio/mpeg' },
    },
  });
  const product = await upsertProduct({
    store,
    config,
    input: {
      id: 'novo-audio',
      name: 'Novo áudio',
      description: 'Descrição',
      benefits: '- Um\n• Dois\n\nTrês',
      usage: 'Ouça antes de dormir.',
      priceCents: 2990,
      active: true,
      file: {
        pathname: 'products/novo-audio.mp3',
        contentType: 'audio/mpeg',
        sizeBytes: 123,
      },
    },
  });
  assert.deepEqual(product.benefits, ['Um', 'Dois', 'Três']);
  assert.equal(product.usage, 'Ouça antes de dormir.');
});

test('conta reivindica compra paga anterior e baixa sempre', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  const { order } = await createCheckout({
    store,
    payment,
    config,
    customer: { name: 'Cliente', email: 'Cliente@Exemplo.com' },
    itemIds: ['arquivo-teste'],
    idempotencyKey: 'teste-colecao-1',
  });
  await applyProviderStatus({
    store,
    orderId: order.id,
    providerStatus: 'processed',
    providerStatusDetail: 'accredited',
  });

  const { account: unverified, sessionToken, verificationToken } = await registerAccount({
    store,
    config,
    name: 'Cliente',
    email: 'cliente@exemplo.com',
    password: 'senha-segura',
  });
  assert.equal(unverified.passwordHash.includes('senha-segura'), false);
  assert.match(unverified.passwordHash, /^scrypt\$/);
  assert.deepEqual(await listCustomerCollection({ store, account: unverified }), []);

  const { account } = await confirmEmailVerification({ store, token: verificationToken });
  const sessionAccount = await getAccountFromSession({ store, config, sessionToken });
  assert.equal(sessionAccount.id, account.id);

  const items = await listCustomerCollection({ store, account });
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Arquivo de teste');

  for (let i = 0; i < 8; i += 1) {
    const download = await createCollectionDownload({
      store,
      config,
      account,
      orderId: order.id,
      productId: 'arquivo-teste',
      now: Date.now() + 365 * 24 * 3600_000,
    });
    assert.match(download.url, /^\/api\/download\?token=/);
    assert.equal(download.filename, 'Arquivo de teste.mov');
  }

  await applyProviderStatus({
    store,
    orderId: order.id,
    providerStatus: 'refunded',
    providerStatusDetail: 'refunded',
  });
  assert.deepEqual(await listCustomerCollection({ store, account }), []);
  await assert.rejects(
    createCollectionDownload({
      store, config, account, orderId: order.id, productId: 'arquivo-teste',
    }),
    /order_not_paid/,
  );
});

test('login recusa senha errada e conta duplicada sem revelar detalhes', async () => {
  const store = new MemoryStore();
  await registerAccount({
    store, config, name: 'Cliente', email: 'a@exemplo.com', password: 'senha-segura',
  });
  await assert.rejects(
    loginAccount({ store, config, email: 'a@exemplo.com', password: 'senha-errada' }),
    /invalid_credentials/,
  );
  await assert.rejects(
    loginAccount({ store, config, email: 'ninguem@exemplo.com', password: 'senha-errada' }),
    /invalid_credentials/,
  );
  await assert.rejects(
    registerAccount({
      store, config, name: 'Outra', email: 'A@exemplo.com', password: 'outra-senha',
    }),
    /account_unavailable/,
  );
});

function mockResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

test('compra logada usa e-mail da conta e cookie é seguro', async () => {
  const store = new MemoryStore();
  await seedProduct(store);
  let confirmationUrl = '';
  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config,
    store,
    payment,
    email: {
      enabled: true,
      async sendAccountConfirmation({ confirmationUrl: url }) {
        confirmationUrl = url;
        return { sent: true };
      },
      async sendWelcome() { return { sent: true }; },
    },
  };
  const registerRes = mockResponse();
  const { accountConfirmEmailHandler, accountRegisterHandler } = await import('../lib/handlers.js');
  await accountRegisterHandler({
    method: 'POST',
    headers: { host: 'loja.exemplo', origin: 'https://loja.exemplo' },
    body: { name: 'Cliente', email: 'conta@exemplo.com', password: 'senha-segura' },
    socket: { remoteAddress: '127.0.0.1' },
  }, registerRes, ctx);
  assert.equal(registerRes.statusCode, 201);
  assert.match(registerRes.headers['set-cookie'], /HttpOnly/);
  assert.match(registerRes.headers['set-cookie'], /SameSite=Lax/);
  assert.match(registerRes.headers['set-cookie'], /Secure/);
  assert.equal(JSON.parse(registerRes.body).account.emailVerified, false);

  const confirmRes = mockResponse();
  await accountConfirmEmailHandler({
    method: 'POST',
    headers: { host: 'loja.exemplo', origin: 'https://loja.exemplo' },
    body: { token: new URL(confirmationUrl).searchParams.get('confirm') },
    socket: { remoteAddress: '127.0.0.1' },
  }, confirmRes, ctx);
  assert.equal(confirmRes.statusCode, 200);
  assert.equal(JSON.parse(confirmRes.body).account.emailVerified, true);

  const checkoutRes = mockResponse();
  await checkoutHandler({
    method: 'POST',
    headers: {
      host: 'loja.exemplo',
      cookie: registerRes.headers['set-cookie'].split(';')[0],
      'idempotency-key': 'teste-logada-1',
    },
    body: {
      itemIds: ['arquivo-teste'],
      customer: { name: 'Cliente', email: 'outro@exemplo.com' },
    },
    socket: { remoteAddress: '127.0.0.1' },
  }, checkoutRes, ctx);
  assert.equal(checkoutRes.statusCode, 201);
  const orderId = JSON.parse(checkoutRes.body).order.id;
  const order = await store.getJson(`system/orders/${orderId}.json`);
  assert.equal(order.customer.email, 'conta@exemplo.com');

  const loginRes = mockResponse();
  await accountLoginHandler({
    method: 'POST',
    headers: { host: 'loja.exemplo', origin: 'https://loja.exemplo' },
    body: { email: 'conta@exemplo.com', password: 'senha-errada' },
    socket: { remoteAddress: '127.0.0.2' },
  }, loginRes, ctx);
  assert.equal(loginRes.statusCode, 401);
  assert.deepEqual(JSON.parse(loginRes.body), { error: 'invalid_credentials' });
});
