import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isTestSiteEnv } from '../lib/domain.js';
import { MemoryStore, TestSiteStore, createStore } from '../lib/store.js';
import { FakePayment, MercadoPagoPayment, createPaymentAdapter } from '../lib/mercado-pago.js';

const testEnv = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'site-teste' };

test('site de teste só na branch site-teste fora de produção', () => {
  assert.equal(isTestSiteEnv(testEnv), true);
  assert.equal(isTestSiteEnv({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'site-teste' }), false);
  assert.equal(isTestSiteEnv({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'main' }), false);
  assert.ok(createPaymentAdapter(testEnv) instanceof FakePayment);
  assert.ok(createStore(testEnv) instanceof TestSiteStore);
});

test('dados do teste separados; catálogo oficial só leitura; download é arquivo de teste', async () => {
  const inner = new MemoryStore({
    'system/catalog.json': { version: 1, products: [{ id: 'banho', file: { pathname: 'products/banho.mp4' } }] },
    __files: { 'products/covers/capa.jpg': { bytes: Buffer.from('capa'), contentType: 'image/jpeg' } },
  });
  const store = new TestSiteStore(inner);
  assert.equal((await store.getJson('system/catalog.json')).products[0].id, 'banho');
  await store.putJson('system/orders/p1.json', { id: 'p1' });
  assert.equal(await inner.getJson('system/orders/p1.json'), null);
  assert.deepEqual(await store.listJsonPaths('system/orders/'), ['system/orders/p1.json']);
  const dl = await store.openDownload('products/banho.mp4');
  assert.match(await new Response(dl.stream).text(), /Arquivo de teste/);
  const cover = await store.openDownload('products/covers/capa.jpg');
  assert.equal(await new Response(cover.stream).text(), 'capa');
  await store.deleteFiles(['products/banho.mp4', 'products/covers/capa.jpg']);
  assert.ok(await inner.headFile('products/covers/capa.jpg'));
});

test('Pix simulado aprova na consulta em outra instância', async () => {
  const a = new FakePayment();
  const pix = await a.createPixOrder({ order: { id: 'pedido1', totalCents: 1999 } });
  const remote = await new FakePayment().getOrder(pix.providerOrderId);
  assert.equal(remote.status, 'processed');
  assert.equal(remote.externalReference, 'pedido1');
  assert.equal(remote.totalCents, 1999);
});

test('payer.email é o da loja, com fallback para a cliente se recusar', async () => {
  const calls = [];
  const ok = new MercadoPagoPayment({
    accessToken: 'x', payerEmail: 'loja@exemplo.com',
    fetchFn: async (url, opts) => {
      calls.push(JSON.parse(opts.body).payer.email);
      return { ok: true, json: async () => ({ id: 'o1', status: 'pending', total_amount: '19.99', transactions: { payments: [{ id: 'p1', payment_method: { qr_code: 'qr' } }] } }) };
    },
  });
  await ok.createPixOrder({ order: { id: 'p1', totalCents: 1999, customer: { name: 'Ana', email: 'ana@exemplo.com' } }, idempotencyKey: 'p1' });
  assert.deepEqual(calls, ['loja@exemplo.com']);

  const calls2 = [];
  const recusa = new MercadoPagoPayment({
    accessToken: 'x', payerEmail: 'loja@exemplo.com',
    fetchFn: async (url, opts) => {
      const email = JSON.parse(opts.body).payer.email;
      calls2.push(email);
      if (email === 'loja@exemplo.com') return { ok: false, status: 400, json: async () => ({}) };
      return { ok: true, json: async () => ({ id: 'o2', status: 'pending', total_amount: '19.99', transactions: { payments: [{ id: 'p2', payment_method: { qr_code: 'qr' } }] } }) };
    },
  });
  const pix = await recusa.createPixOrder({ order: { id: 'p2', totalCents: 1999, customer: { name: 'Ana', email: 'ana@exemplo.com' } }, idempotencyKey: 'p2' });
  assert.deepEqual(calls2, ['loja@exemplo.com', 'ana@exemplo.com']);
  assert.equal(pix.qrCode, 'qr');
});

test('bolinha da conta redonda 42x42 sem sombra na coleção', async () => {
  const html = await readFile(new URL('../colecao.html', import.meta.url), 'utf8');
  assert.match(html, /id="bola-conta-normal"/);
  assert.match(html, /\.pph \.acct-btn\{[^}]*width:42px!important;height:42px!important/);
  assert.match(html, /\.pph \.acct-btn\{[^}]*padding:0!important/);
  assert.match(html, /\.pph \.acct-btn\{[^}]*border-radius:50%!important;box-shadow:none!important/);
});

test('conta com respiro harmônico, sem vão estranho', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="conta-espacamento-harmonico"/);
  assert.match(html, /\.pp-acct-in\{display:flex!important;flex-direction:column!important;gap:2px!important\}/);
  assert.match(html, /\.pp-acct-row\{[^}]*min-height:48px!important;margin:0!important;[^}]*padding:8px 12px!important/);
});
