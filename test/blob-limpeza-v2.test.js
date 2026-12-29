import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { MemoryStore } from '../lib/store.js';
import { blobInventory, cleanupBlobOrphans, upsertProduct, CATALOG_PATH } from '../lib/domain.js';

const config = { tokenSecret: 'x'.repeat(40), seedTestProduct: false };

async function setup() {
  const store = new MemoryStore({ __files: {
    'products/banho.mp4': { bytes: Buffer.alloc(67000) },
    'products/covers/banho.jpg': { bytes: Buffer.alloc(1000) },
    'products/orfao1.mp4': { bytes: Buffer.alloc(120000) },
    'products/covers/orfa.jpg': { bytes: Buffer.alloc(5000) },
    'products/pedido.mp4': { bytes: Buffer.alloc(3000) },
  } });
  await upsertProduct({ store, config, input: {
    id: 'banho', name: 'Banho de Vênus', priceCents: 1999, active: true,
    description: 'D', benefits: 'B', usage: 'U',
    file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 67000 },
    cover: { pathname: 'products/covers/banho.jpg', contentType: 'image/jpeg', sizeBytes: 1000 },
  } });
  await store.putJson('system/orders/o1.json', {
    id: 'o1', status: 'paid', items: [{ productId: 'x', filePathname: 'products/pedido.mp4' }],
  });
  await store.putJson('system/accounts/a.json', { id: 'a', email: 'a@exemplo.com' });
  return store;
}

test('inventário: UMA listagem, órfãos certos, em uso preservado', async () => {
  const store = await setup();
  let listagens = 0;
  const orig = store.listAllFiles.bind(store);
  store.listAllFiles = async () => { listagens += 1; return orig(); };
  store.listJsonPaths = async () => { throw new Error('não deve listar de novo'); };
  const inv = await blobInventory(store, config);
  assert.equal(listagens, 1);
  // Regra da Pretty: o que não está na loja não está em uso — pedido antigo
  // não segura arquivo (quem comprou baixa o arquivo atual do produto).
  assert.deepEqual(inv.orfaos.map((i) => i.pathname).sort(),
    ['products/covers/orfa.jpg', 'products/orfao1.mp4', 'products/pedido.mp4']);
  assert.equal(inv.orfaosBytes, 128000);
  assert.ok(inv.emUso.some((i) => i.pathname === 'products/banho.mp4'));
  assert.ok(!inv.emUso.some((i) => i.pathname === 'products/pedido.mp4'));
});

test('limpeza apaga só órfãos e mantém produto/conta/pedido (dados)', async () => {
  const store = await setup();
  const r = await cleanupBlobOrphans(store, config);
  assert.equal(r.liberadoBytes, 128000);
  assert.equal(await store.headFile('products/orfao1.mp4'), null);
  assert.ok(await store.headFile('products/banho.mp4'));
  assert.equal(await store.headFile('products/pedido.mp4'), null);
  assert.ok(await store.getJson('system/orders/o1.json'));
  assert.ok(await store.getJson('system/accounts/a.json'));
  assert.ok(await store.getJson(CATALOG_PATH));
});

test('admin tem botão Ver o que está pesando e Esvaziar o lixo', () => {
  const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /Ver o que está pesando/);
  assert.match(admin, /Esvaziar o lixo/);
  assert.match(admin, /blob-inventory/);
  assert.match(admin, /blob-cleanup/);
});
