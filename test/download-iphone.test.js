import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import {
  applyProviderStatus, confirmEmailVerification, contentDispositionAttachment,
  createCheckout, createCollectionDownload, createDownloadLinks,
  downloadFilename, registerAccount,
} from '../lib/domain.js';
import { downloadHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40),
  downloadTtlMs: 48 * 3600_000,
  signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 2,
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

class MockResponse extends Writable {
  constructor() {
    super();
    this.statusCode = 0;
    this.headers = {};
    this.chunks = [];
    this.headersSent = false;
  }
  setHeader(name, value) { this.headers[name.toLowerCase()] = value; }
  removeHeader(name) { delete this.headers[name.toLowerCase()]; }
  _write(chunk, _encoding, callback) {
    this.headersSent = true;
    this.chunks.push(Buffer.from(chunk));
    callback();
  }
  get body() { return Buffer.concat(this.chunks); }
  get text() { return this.body.toString('utf8'); }
}

async function paidOrder() {
  const bytes = Buffer.from('0123456789abcdef');
  const store = new MemoryStore({
    __files: {
      'products/arquivo.mov': { bytes, contentType: 'video/quicktime' },
    },
  });
  await store.putJson('system/catalog.json', {
    version: 1,
    products: [{
      id: 'arquivo-teste',
      kind: 'ready',
      name: 'Áudio da Pretty / edição especial',
      description: 'Teste',
      benefits: [],
      usage: '',
      priceCents: 100,
      active: true,
      file: { pathname: 'products/arquivo.mov', contentType: 'video/quicktime', sizeBytes: bytes.length },
    }],
  });
  const { order, accessToken } = await createCheckout({
    store, payment, config,
    customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
    itemIds: ['arquivo-teste'],
    idempotencyKey: 'download-iphone-1',
  });
  await applyProviderStatus({
    store, orderId: order.id,
    providerStatus: 'processed', providerStatusDetail: 'accredited',
  });
  const ctx = {
    env: { NODE_ENV: 'production' },
    config,
    store,
    payment,
    email: { enabled: false },
  };
  return { store, order, accessToken, ctx, bytes };
}

async function callDownload(ctx, url, { method = 'GET', headers = {} } = {}) {
  const res = new MockResponse();
  await downloadHandler({
    method,
    url,
    headers: { host: 'loja.exemplo', ...headers },
    socket: { remoteAddress: '127.0.0.1' },
  }, res, ctx);
  return res;
}

test('nome do arquivo é amigável, sanitizado e mantém a extensão', () => {
  assert.equal(
    downloadFilename('../Áudio da Pretty / edição especial.mov', 'products/x.mov'),
    'Áudio da Pretty edição especial.mov',
  );
  assert.equal(downloadFilename('', 'products/x.mp3'), 'audio.mp3');
  assert.match(
    contentDispositionAttachment('Áudio da Pretty.mov'),
    /^attachment; filename="Audio da Pretty\.mov"; filename\*=UTF-8''/,
  );
});

test('link pós-compra entrega anexo e Range da mesma sessão não conta de novo', async () => {
  const { store, order, accessToken, ctx, bytes } = await paidOrder();
  const [link] = await createDownloadLinks({
    store, config, orderId: order.id, accessToken,
  });
  const url = `/api/download?token=${encodeURIComponent(link.token)}`;

  const head = await callDownload(ctx, url, { method: 'HEAD' });
  assert.equal(head.statusCode, 200);
  assert.match(head.headers['content-disposition'], /^attachment;/);
  assert.equal(head.headers['content-type'], 'video/quicktime');
  assert.equal(head.headers['content-length'], String(bytes.length));
  assert.equal(head.body.length, 0);

  const first = await callDownload(ctx, url);
  assert.equal(first.statusCode, 302);
  assert.match(first.headers.location, /^\/api\/download\?token=.+&session=/);

  const full = await callDownload(ctx, first.headers.location);
  assert.equal(full.statusCode, 200);
  assert.match(full.headers['content-disposition'], /^attachment; filename="Audio da Pretty edicao especial\.mov"/);
  assert.match(full.headers['content-disposition'], /filename\*=UTF-8''/);
  assert.equal(full.headers['content-length'], String(bytes.length));
  assert.deepEqual(full.body, bytes);

  const range = await callDownload(ctx, first.headers.location, {
    headers: { range: 'bytes=2-5' },
  });
  assert.equal(range.statusCode, 206);
  assert.equal(range.headers['content-range'], `bytes 2-5/${bytes.length}`);
  assert.equal(range.headers['content-length'], '4');
  assert.equal(range.text, '2345');

  const grants = await store.listJsonPaths('system/grants/');
  assert.equal(grants.length, 1);
  assert.equal((await store.getJson(grants[0])).count, 1);

  const second = await callDownload(ctx, url);
  assert.equal(second.statusCode, 302);
  const third = await callDownload(ctx, url);
  assert.equal(third.statusCode, 410);
  assert.deepEqual(JSON.parse(third.text), { error: 'download_limit_reached' });
});

test('grant expirado e pedido reembolsado não baixam', async () => {
  const expired = await paidOrder();
  const [expiredLink] = await createDownloadLinks({
    store: expired.store, config, orderId: expired.order.id, accessToken: expired.accessToken,
  });
  const [grantPath] = await expired.store.listJsonPaths('system/grants/');
  const grant = await expired.store.getJson(grantPath);
  grant.exp = Date.now() - 1000;
  await expired.store.putJson(grantPath, grant);
  const expiredRes = await callDownload(
    expired.ctx,
    `/api/download?token=${encodeURIComponent(expiredLink.token)}`,
  );
  assert.equal(expiredRes.statusCode, 410);
  assert.deepEqual(JSON.parse(expiredRes.text), { error: 'download_expired' });

  const refunded = await paidOrder();
  const [link] = await createDownloadLinks({
    store: refunded.store, config, orderId: refunded.order.id, accessToken: refunded.accessToken,
  });
  await applyProviderStatus({
    store: refunded.store, orderId: refunded.order.id,
    providerStatus: 'refunded', providerStatusDetail: 'refunded',
  });
  const refundedRes = await callDownload(
    refunded.ctx,
    `/api/download?token=${encodeURIComponent(link.token)}`,
  );
  assert.equal(refundedRes.statusCode, 403);
  assert.deepEqual(JSON.parse(refundedRes.text), { error: 'order_not_paid' });
});

test('coleção entrega anexo na mesma origem e exige conta confirmada logada', async () => {
  const { store, order, ctx, bytes } = await paidOrder();
  const registered = await registerAccount({
    store, config, name: 'Cliente', email: 'cliente@exemplo.com', password: 'senha-segura',
  });
  await assert.rejects(
    createCollectionDownload({
      store, config, account: registered.account,
      orderId: order.id, productId: 'arquivo-teste',
    }),
    /email_not_verified/,
  );
  const { account } = await confirmEmailVerification({
    store, token: registered.verificationToken,
  });
  const download = await createCollectionDownload({
    store, config, account, orderId: order.id, productId: 'arquivo-teste',
  });
  assert.match(download.url, /^\/api\/download\?token=/);
  assert.doesNotMatch(download.url, /downloads\.invalid|blob\.vercel-storage/);

  const anonymous = await callDownload(ctx, download.url);
  assert.equal(anonymous.statusCode, 403);

  const cookie = `pp_customer=${encodeURIComponent(registered.sessionToken)}`;
  const full = await callDownload(ctx, download.url, { headers: { cookie } });
  assert.equal(full.statusCode, 200);
  assert.match(full.headers['content-disposition'], /^attachment;/);
  assert.deepEqual(full.body, bytes);

  const range = await callDownload(ctx, download.url, {
    headers: { cookie, range: 'bytes=-4' },
  });
  assert.equal(range.statusCode, 206);
  assert.equal(range.text, 'cdef');

  await applyProviderStatus({
    store, orderId: order.id,
    providerStatus: 'refunded', providerStatusDetail: 'refunded',
  });
  const refunded = await callDownload(ctx, download.url, { headers: { cookie } });
  assert.equal(refunded.statusCode, 403);
});
