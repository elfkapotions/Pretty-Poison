import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobStore, MemoryStore } from '../lib/store.js';
import { blobInventory, configFromEnv } from '../lib/domain.js';

test('listagem do Blob tenta de novo em falha passageira', async () => {
  const store = new BlobStore({ token: 'teste' });
  let chamadas = 0;
  store.sdk = {
    list: async () => {
      chamadas += 1;
      if (chamadas < 3) throw new Error('BlobServiceRateLimited');
      return {
        blobs: [{ pathname: 'system/accounts/a.json', size: 10, uploadedAt: null }],
        hasMore: false, cursor: undefined,
      };
    },
  };
  const paths = await store.listJsonPaths('system/accounts/');
  assert.deepEqual(paths, ['system/accounts/a.json']);
  assert.equal(chamadas, 3);
});

test('inventário usa uma listagem só (pedidos saem da mesma lista)', async () => {
  const store = new MemoryStore({
    'system/catalog.json': { version: 2, products: [] },
    'system/orders/o1.json': { id: 'o1', status: 'paid', items: [{ filePathname: 'products/comprado.mp4' }] },
    __files: { 'products/comprado.mp4': { bytes: Buffer.alloc(50) } },
  });
  let listagens = 0;
  const original = store.listJsonPaths.bind(store);
  store.listJsonPaths = async (...args) => { listagens += 1; return original(...args); };
  const inv = await blobInventory(store, configFromEnv({}));
  assert.equal(listagens, 0);
  assert.ok(inv.emUso.some((i) => i.pathname === 'products/comprado.mp4'));
});
