import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyProviderStatus, confirmEmailVerification, createCheckout,
  listCustomerCollection, openProductCover, registerAccount, upsertProduct,
} from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000, signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5, pixExpirationMinutes: 30, seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};
const payment = {
  async createPixOrder({ order }) {
    return { providerOrderId: `p-${order.id}`, providerPaymentId: `pay-${order.id}`, status: 'pending', qrCode: 'pix' };
  },
};
const files = {
  'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
  'products/b.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
  'products/covers/a.jpg': { bytes: Buffer.from('jpegdata'), contentType: 'image/jpeg' },
};
const base = { priceCents: 2990, active: true, description: 'Desc', benefits: 'Um\nDois', usage: 'Fones.' };

async function setup() {
  const store = new MemoryStore({ __files: files });
  await upsertProduct({ store, config, input: { ...base, id: 'audio-a', name: 'Áudio A',
    file: { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 },
    cover: { pathname: 'products/covers/a.jpg', contentType: 'image/jpeg', sizeBytes: 8 } } });
  await upsertProduct({ store, config, input: { ...base, id: 'audio-b', name: 'Áudio B',
    file: { pathname: 'products/b.mp3', contentType: 'audio/mpeg', sizeBytes: 10 } } });
  const { order } = await createCheckout({ store, payment, config,
    customer: { name: 'Cliente', email: 'c@exemplo.com' }, itemIds: ['audio-a', 'audio-b'], idempotencyKey: 'teste-capa-colecao-1' });
  await applyProviderStatus({ store, orderId: order.id, providerStatus: 'processed', providerStatusDetail: 'accredited' });
  const { verificationToken } = await registerAccount({ store, config, name: 'Cliente', email: 'c@exemplo.com', password: 'senha-segura' });
  const { account } = await confirmEmailVerification({ store, token: verificationToken });
  return { store, account };
}

test('coleção traz detalhes e capa só de quem tem', async () => {
  const { store, account } = await setup();
  const items = await listCustomerCollection({ store, account });
  const a = items.find((i) => i.productId === 'audio-a');
  const b = items.find((i) => i.productId === 'audio-b');
  assert.deepEqual(a.benefits, ['Um', 'Dois']);
  assert.equal(a.usage, 'Fones.');
  assert.equal(a.description, 'Desc');
  assert.equal(a.coverUrl, '/api/account?action=cover&productId=audio-a');
  assert.equal(b.coverUrl, null);
  assert.equal(JSON.stringify(items).includes('products/'), false);
});

test('capa é entregue; sem capa ou inexistente dá null', async () => {
  const { store } = await setup();
  const cover = await openProductCover({ store, productId: 'audio-a' });
  assert.equal(cover.contentType, 'image/jpeg');
  assert.equal(await openProductCover({ store, productId: 'audio-b' }), null);
  assert.equal(await openProductCover({ store, productId: 'nao-existe' }), null);
});

test('regravar produto sem capa nova mantém a capa; capa inválida é recusada', async () => {
  const { store } = await setup();
  const again = await upsertProduct({ store, config, input: { ...base, id: 'audio-a', name: 'Áudio A2',
    file: { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 } } });
  assert.equal(again.cover.pathname, 'products/covers/a.jpg');
  await assert.rejects(upsertProduct({ store, config, input: { ...base, id: 'audio-b', name: 'Áudio B',
    file: { pathname: 'products/b.mp3', contentType: 'audio/mpeg', sizeBytes: 10 },
    cover: { pathname: 'products/covers/x.gif', contentType: 'image/gif', sizeBytes: 5 } } }), /invalid_cover_type/);
});

test('produto à venda expõe coverUrl público; capa só sai de produto ativo', async () => {
  const { store } = await setup();
  const { listPublicProducts, openPublicProductCover } = await import('../lib/domain.js');
  const list = await listPublicProducts(store, config);
  assert.equal(list.find((p) => p.id === 'audio-a').coverUrl, '/api/account?action=product-cover&productId=audio-a');
  assert.equal(list.find((p) => p.id === 'audio-b').coverUrl, null);
  assert.equal(JSON.stringify(list).includes('products/'), false);
  assert.equal((await openPublicProductCover({ store, productId: 'audio-a' })).contentType, 'image/jpeg');
  assert.equal(await openPublicProductCover({ store, productId: 'audio-b' }), null);
  await upsertProduct({ store, config, input: { ...base, id: 'audio-a', name: 'Áudio A', active: false,
    file: { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 } } });
  assert.equal(await openPublicProductCover({ store, productId: 'audio-a' }), null);
});
