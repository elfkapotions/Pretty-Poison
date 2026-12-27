import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../lib/store.js';
import { blobInventory, cleanupBlobOrphans, configFromEnv } from '../lib/domain.js';

test('inventário separa em uso, dados e órfãos; limpeza apaga só órfãos', async () => {
  const store = new MemoryStore({
    'system/catalog.json': { version: 2, products: [
      { id: 'banho', kind: 'ready', name: 'Banho', active: true,
        file: { pathname: 'products/banho.mp4', sizeBytes: 100 }, cover: { pathname: 'products/covers/banho.png', sizeBytes: 10 } },
      { id: 'produto-teste', kind: 'ready', name: 'Teste', active: true,
        file: { pathname: 'products/teste.mp4', sizeBytes: 5 } },
    ]},
    'system/orders/o1.json': { id: 'o1', status: 'paid', items: [{ productId: 'x', filePathname: 'products/comprado.mp4' }] },
    'system/accounts/a1.json': { id: 'a1', email: 'a@a.com' },
    __files: {
      'products/banho.mp4': { bytes: Buffer.alloc(100) },
      'products/covers/banho.png': { bytes: Buffer.alloc(10) },
      'products/teste.mp4': { bytes: Buffer.alloc(5) },
      'products/comprado.mp4': { bytes: Buffer.alloc(50) },
      'products/copia-antiga.mp4': { bytes: Buffer.alloc(80) },
      'products/covers/capa-velha.png': { bytes: Buffer.alloc(7) },
    },
  });
  const config = configFromEnv({});
  const inv = await blobInventory(store, config);
  assert.equal(inv.orfaos.length, 2);
  assert.equal(inv.orfaosBytes, 87);
  const r = await cleanupBlobOrphans(store, config);
  assert.equal(r.liberadoBytes, 87);
  const depois = await blobInventory(store, config);
  assert.equal(depois.orfaos.length, 0);
  assert.ok(depois.emUso.some((i) => i.pathname === 'products/banho.mp4'));
  assert.ok(depois.emUso.some((i) => i.pathname === 'products/teste.mp4'));
  assert.ok(depois.emUso.some((i) => i.pathname === 'products/comprado.mp4'));
  assert.ok(await store.getJson('system/accounts/a1.json'));
});
