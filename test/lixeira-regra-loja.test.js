import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryStore } from '../lib/store.js';
import {
  blobInventory, cleanupBlobOrphans, upsertProduct,
  resolveItemFilePathname, authorizeCollectionDownload, createCollectionDownload,
} from '../lib/domain.js';

const config = { tokenSecret: 'x'.repeat(40), seedTestProduct: false, signedUrlTtlMs: 600000 };

// Caso real da Pretty: só 2 vídeos na loja (banho.mp4 + comprimido.mp4) e
// um .mov antigo de 122,7 MB que só um pedido antigo referenciava.
async function setup() {
  const store = new MemoryStore({ __files: {
    'products/banho.mp4': { bytes: Buffer.alloc(66300) },
    'products/video-comprimido.mp4': { bytes: Buffer.alloc(25400) },
    'products/covers/banho.png': { bytes: Buffer.alloc(1500) },
    'products/covers/corpo.png': { bytes: Buffer.alloc(800) },
    'products/antigo.mov': { bytes: Buffer.alloc(122700) },
  } });
  const base = { priceCents: 1999, active: true, description: 'D', benefits: 'B', usage: 'U' };
  await upsertProduct({ store, config, input: { ...base, id: 'banho', name: 'Banho',
    file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 66300 },
    cover: { pathname: 'products/covers/banho.png', contentType: 'image/png', sizeBytes: 1500 } } });
  await upsertProduct({ store, config, input: { ...base, id: 'corpo', name: 'Corpo',
    file: { pathname: 'products/video-comprimido.mp4', contentType: 'video/mp4', sizeBytes: 25400 },
    cover: { pathname: 'products/covers/corpo.png', contentType: 'image/png', sizeBytes: 800 } } });
  await store.putJson('system/orders/order-1.json', {
    id: 'order-1', status: 'paid', customer: { email: 'a@exemplo.com' },
    items: [{ productId: 'corpo', name: 'Corpo', priceCents: 1499, filePathname: 'products/antigo.mov' }],
  });
  return store;
}

test('regra: o que não está na loja não está em uso (.mov antigo é lixo)', async () => {
  const store = await setup();
  const inv = await blobInventory(store, config);
  assert.deepEqual(inv.emUso.map((i) => i.pathname).sort(), [
    'products/banho.mp4', 'products/covers/banho.png',
    'products/covers/corpo.png', 'products/video-comprimido.mp4',
  ]);
  assert.deepEqual(inv.orfaos.map((i) => i.pathname), ['products/antigo.mov']);
});

test('esvaziar remove o .mov e mantém os 2 vídeos, capas e dados', async () => {
  const store = await setup();
  const r = await cleanupBlobOrphans(store, config);
  assert.equal(r.liberadoBytes, 122700);
  assert.equal(await store.headFile('products/antigo.mov'), null);
  assert.ok(await store.headFile('products/banho.mp4'));
  assert.ok(await store.headFile('products/video-comprimido.mp4'));
  assert.ok(await store.headFile('products/covers/banho.png'));
  assert.ok(await store.getJson('system/orders/order-1.json'));
});

test('quem comprou antes baixa o arquivo atual do produto', async () => {
  const store = await setup();
  const item = { productId: 'corpo', filePathname: 'products/antigo.mov' };
  assert.equal(await resolveItemFilePathname(store, item), 'products/video-comprimido.mp4');
  const account = { id: 'acc1', email: 'a@exemplo.com', emailVerifiedAt: new Date().toISOString() };
  const created = await createCollectionDownload({ store, config, account, orderId: 'order-1', productId: 'corpo' });
  assert.match(created.filename, /\.mp4$/);
  const token = new URL(created.url, 'https://x.example').searchParams.get('token');
  const authorized = await authorizeCollectionDownload({ store, config, token, account });
  assert.equal(authorized.filePathname, 'products/video-comprimido.mp4');
});
