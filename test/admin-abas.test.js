import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyProviderStatus, confirmEmailVerification, createCheckout, createCollectionDownload,
  deleteProduct, listCustomerCollection, listPublicProducts, registerAccount,
  setProductActive, upsertProduct,
} from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';
import { adminLogin } from '../lib/admin.js';
import { adminProductsHandler } from '../lib/handlers.js';

const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000, signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5, pixExpirationMinutes: 30, seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};
const env = { ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'x'.repeat(40) };
const payment = {
  async createPixOrder({ order }) {
    return { providerOrderId: `p-${order.id}`, providerPaymentId: `pay-${order.id}`, status: 'pending', qrCode: 'pix' };
  },
};
const files = {
  'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
  'products/covers/a.jpg': { bytes: Buffer.from('jpegdata'), contentType: 'image/jpeg' },
};
const base = { priceCents: 2990, active: true, description: 'Desc', benefits: 'Um\nDois', usage: 'Fones.' };

async function setup() {
  const store = new MemoryStore({ __files: files });
  await upsertProduct({ store, config, input: { ...base, id: 'audio-a', name: 'Áudio A',
    file: { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 },
    cover: { pathname: 'products/covers/a.jpg', contentType: 'image/jpeg', sizeBytes: 8 } } });
  const { order } = await createCheckout({ store, payment, config,
    customer: { name: 'Cliente', email: 'c@exemplo.com' }, itemIds: ['audio-a'], idempotencyKey: 'teste-admin-abas-1' });
  await applyProviderStatus({ store, orderId: order.id, providerStatus: 'processed', providerStatusDetail: 'accredited' });
  const { verificationToken } = await registerAccount({ store, config, name: 'Cliente', email: 'c@exemplo.com', password: 'senha-segura' });
  const { account } = await confirmEmailVerification({ store, token: verificationToken });
  return { store, account, order };
}

test('editar sem reenviar arquivo mantém arquivo e capa; novo sem arquivo é recusado', async () => {
  const { store } = await setup();
  const editado = await upsertProduct({ store, config, input: {
    ...base, id: 'audio-a', name: 'Áudio A editado', priceCents: 1990,
  } });
  assert.equal(editado.name, 'Áudio A editado');
  assert.equal(editado.priceCents, 1990);
  assert.equal(editado.file.pathname, 'products/a.mp3');
  assert.equal(editado.cover.pathname, 'products/covers/a.jpg');
  await assert.rejects(
    upsertProduct({ store, config, input: { ...base, id: 'audio-novo', name: 'Novo' } }),
    /product_file_missing/,
  );
});

test('indisponibilizar tira da loja e bloqueia compra; reativar volta; coleção intacta', async () => {
  const { store, account, order } = await setup();
  const off = await setProductActive({ store, config, id: 'audio-a', active: false });
  assert.equal(off.active, false);
  assert.equal(JSON.stringify(off).includes('products/'), false);
  assert.equal((await listPublicProducts(store, config)).length, 0);
  await assert.rejects(createCheckout({ store, payment, config,
    customer: { name: 'Outra', email: 'o@exemplo.com' }, itemIds: ['audio-a'],
    idempotencyKey: 'teste-admin-abas-2' }), /product_inactive/);
  // Quem já comprou continua na coleção e baixando.
  assert.equal((await listCustomerCollection({ store, account })).length, 1);
  const download = await createCollectionDownload({
    store, config, account, orderId: order.id, productId: 'audio-a',
  });
  assert.match(download.url, /^\/api\/download\?token=/);
  const on = await setProductActive({ store, config, id: 'audio-a', active: true });
  assert.equal(on.active, true);
  assert.equal((await listPublicProducts(store, config)).length, 1);
});

test('excluir é de vez do Blob; com compra paga, só com confirmação reforçada', async () => {
  const { store } = await setup();
  // Sem confirmação reforçada, compra paga barra a exclusão e nada some.
  await assert.rejects(
    deleteProduct({ store, config, id: 'audio-a' }),
    (error) => error.code === 'product_has_purchases' && error.details?.paidPurchases === 1,
  );
  assert.equal((await listPublicProducts(store, config)).length, 1);
  assert.ok(await store.headFile('products/a.mp3'));
  const deleted = await deleteProduct({ store, config, id: 'audio-a', confirmPurchases: true });
  assert.equal(deleted.id, 'audio-a');
  assert.equal(deleted.deletedFromBlob, true);
  assert.equal(JSON.stringify(deleted).includes('products/'), false);
  assert.equal((await listPublicProducts(store, config)).length, 0);
  // Arquivo e capa apagados de vez do Blob.
  assert.equal(await store.headFile('products/a.mp3'), null);
  assert.equal(await store.headFile('products/covers/a.jpg'), null);
  await assert.rejects(deleteProduct({ store, config, id: 'audio-a' }), /product_not_found/);
});

function fakeRes() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(k, v) { this.headers[k] = v; },
    end(body = '') { this.body = body; },
  };
}

test('ações do admin exigem login; logada, indisponibiliza e exclui pelo endpoint', async () => {
  const { store } = await setup();
  const ctx = { store, config, env };
  for (const body of [
    { action: 'set-active', id: 'audio-a', active: false },
    { action: 'delete', id: 'audio-a' },
  ]) {
    const res = fakeRes();
    await adminProductsHandler({ method: 'POST', url: '/api/admin/products', headers: {}, body }, res, ctx);
    assert.equal(res.statusCode, 401);
  }
  assert.equal((await listPublicProducts(store, config)).length, 1);

  const token = adminLogin({ password: env.ADMIN_PASSWORD, env });
  const headers = { cookie: `pp_admin=${encodeURIComponent(token)}` };
  const resOff = fakeRes();
  await adminProductsHandler({ method: 'POST', url: '/api/admin/products', headers,
    body: { action: 'set-active', id: 'audio-a', active: false } }, resOff, ctx);
  assert.equal(resOff.statusCode, 200);
  assert.equal(JSON.parse(resOff.body).product.active, false);
  assert.equal(resOff.body.includes('products/'), false);

  const resSemConfirmar = fakeRes();
  await adminProductsHandler({ method: 'POST', url: '/api/admin/products', headers,
    body: { action: 'delete', id: 'audio-a' } }, resSemConfirmar, ctx);
  assert.equal(resSemConfirmar.statusCode, 409);
  assert.equal(JSON.parse(resSemConfirmar.body).error, 'product_has_purchases');
  assert.equal(JSON.parse(resSemConfirmar.body).paidPurchases, 1);
  assert.equal(resSemConfirmar.body.includes('@exemplo.com'), false);
  const resDel = fakeRes();
  await adminProductsHandler({ method: 'POST', url: '/api/admin/products', headers,
    body: { action: 'delete', id: 'audio-a', confirmPurchases: true } }, resDel, ctx);
  assert.equal(resDel.statusCode, 200);
  assert.equal(JSON.parse(resDel.body).deleted, true);
  assert.equal(JSON.parse(resDel.body).deletedFromBlob, true);
  assert.equal(await store.headFile('products/a.mp3'), null);
});
