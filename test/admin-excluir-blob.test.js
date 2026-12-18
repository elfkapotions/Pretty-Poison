import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteProduct, listPublicProducts, upsertProduct } from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000, signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5, pixExpirationMinutes: 30, seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};
const base = { priceCents: 2990, active: true, description: 'Desc', benefits: 'Um', usage: 'Fones.' };
const files = {
  'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
  'products/covers/a.jpg': { bytes: Buffer.from('jpegdata'), contentType: 'image/jpeg' },
  'products/b.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
};

async function criar(store, id, name, pathname, coverPathname) {
  await upsertProduct({ store, config, input: { ...base, id, name,
    file: { pathname, contentType: 'audio/mpeg', sizeBytes: 10 },
    ...(coverPathname
      ? { cover: { pathname: coverPathname, contentType: 'image/jpeg', sizeBytes: 8 } }
      : {}) } });
}

test('sem compras: excluir apaga cadastro, arquivo e capa do Blob', async () => {
  const store = new MemoryStore({ __files: files });
  await criar(store, 'audio-a', 'Áudio A', 'products/a.mp3', 'products/covers/a.jpg');
  const deleted = await deleteProduct({ store, config, id: 'audio-a' });
  assert.equal(deleted.deletedFromBlob, true);
  assert.equal(deleted.deletedFiles, 2);
  assert.equal(deleted.paidPurchases, 0);
  assert.equal((await listPublicProducts(store, config)).length, 0);
  assert.equal(await store.headFile('products/a.mp3'), null);
  assert.equal(await store.headFile('products/covers/a.jpg'), null);
});

test('arquivo compartilhado com outro áudio não é apagado do Blob', async () => {
  const store = new MemoryStore({ __files: files });
  await criar(store, 'audio-a', 'Áudio A', 'products/a.mp3', 'products/covers/a.jpg');
  await criar(store, 'audio-b', 'Áudio B', 'products/a.mp3', 'products/covers/a.jpg');
  const deleted = await deleteProduct({ store, config, id: 'audio-a' });
  assert.equal(deleted.keptSharedFiles, 2);
  assert.equal(deleted.deletedFiles, 0);
  assert.ok(await store.headFile('products/a.mp3'));
  assert.ok(await store.headFile('products/covers/a.jpg'));
  assert.deepEqual((await listPublicProducts(store, config)).map((p) => p.id), ['audio-b']);
});

test('falha ao apagar no Blob não finge sucesso e mantém o cadastro', async () => {
  const store = new MemoryStore({ __files: files });
  await criar(store, 'audio-a', 'Áudio A', 'products/a.mp3', 'products/covers/a.jpg');
  store.deleteFiles = async () => { throw new Error('blob_down'); };
  await assert.rejects(
    deleteProduct({ store, config, id: 'audio-a' }),
    /blob_delete_failed/,
  );
  assert.equal((await listPublicProducts(store, config)).length, 1);
  assert.ok(await store.headFile('products/a.mp3'));
});

test('salvar áudio novo já nasce disponível na loja; desmarcar é escolha dela', async () => {
  const store = new MemoryStore({ __files: files });
  const { active, ...semActive } = base;
  await upsertProduct({ store, config, input: { ...semActive, id: 'audio-novo', name: 'Áudio Novo',
    file: { pathname: 'products/b.mp3', contentType: 'audio/mpeg', sizeBytes: 10 } } });
  assert.deepEqual((await listPublicProducts(store, config)).map((p) => p.id), ['audio-novo']);
  // Editar sem mandar active não esconde nem reativa sozinho.
  await upsertProduct({ store, config, input: { ...semActive, id: 'audio-novo', name: 'Áudio Novo', priceCents: 1990 } });
  assert.equal((await listPublicProducts(store, config)).length, 1);
  // Só fica indisponível se ela desmarcar de propósito.
  await upsertProduct({ store, config, input: { ...base, active: false, id: 'audio-novo', name: 'Áudio Novo' } });
  assert.equal((await listPublicProducts(store, config)).length, 0);
});
