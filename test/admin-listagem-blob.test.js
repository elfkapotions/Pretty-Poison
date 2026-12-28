import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobStore, MemoryStore } from '../lib/store.js';
import { blobInventory, configFromEnv } from '../lib/domain.js';

test('listagem do Blob não repete chamada que falhou (não amplifica limite)', async () => {
  const store = new BlobStore({ token: 'teste' });
  let chamadas = 0;
  store.sdk = {
    list: async () => {
      chamadas += 1;
      const erro = new Error('rate limited');
      erro.name = 'BlobServiceRateLimited';
      throw erro;
    },
  };
  await assert.rejects(() => store.listJsonPaths('system/accounts/'), (e) => {
    assert.equal(e.code, 'blob_list_failed');
    assert.equal(e.causeName, 'BlobServiceRateLimited');
    return true;
  });
  assert.equal(chamadas, 1);
});

test('listagem do Blob reaproveita cache de 60s e passa storeId', async () => {
  const store = new BlobStore({ token: 'teste', storeId: 'store_x' });
  let chamadas = 0;
  let opcoes;
  store.sdk = {
    list: async (opts) => {
      chamadas += 1;
      opcoes = opts;
      return {
        blobs: [{ pathname: 'system/accounts/a.json', size: 10, uploadedAt: null }],
        hasMore: false, cursor: undefined,
      };
    },
  };
  assert.deepEqual(await store.listJsonPaths('system/accounts/'), ['system/accounts/a.json']);
  assert.deepEqual(await store.listJsonPaths('system/accounts/'), ['system/accounts/a.json']);
  assert.equal(chamadas, 1);
  assert.equal(opcoes.storeId, 'store_x');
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
