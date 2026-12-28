import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { listPublicProducts, setProductActive, upsertProduct } from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';

const config = { seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024 };
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');

test('rascunho salva incompleto, fica fora da vitrine e só publica completo', async () => {
  const store = new MemoryStore({ __files: {
    'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
  } });
  const rascunho = await upsertProduct({ store, config, input: {
    id: 'rascunho-a', name: 'Áudio em rascunho', active: false, priceCents: 0,
  } });
  assert.equal(rascunho.active, false);
  assert.equal(rascunho.file, null);
  assert.equal((await listPublicProducts(store, config)).length, 0);
  await assert.rejects(
    setProductActive({ store, config, id: 'rascunho-a', active: true }),
    /draft_missing_price/,
  );
  await upsertProduct({ store, config, input: {
    id: 'rascunho-a', name: 'Áudio em rascunho', active: false, priceCents: 1990,
  } });
  await assert.rejects(
    setProductActive({ store, config, id: 'rascunho-a', active: true }),
    /draft_missing_file/,
  );
  await upsertProduct({ store, config, input: {
    id: 'rascunho-a', name: 'Áudio em rascunho', active: false, priceCents: 1990,
    file: { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 },
  } });
  const publicado = await setProductActive({ store, config, id: 'rascunho-a', active: true });
  assert.equal(publicado.active, true);
  assert.equal((await listPublicProducts(store, config)).length, 1);
});

test('publicar sem arquivo continua recusado', async () => {
  const store = new MemoryStore();
  await assert.rejects(
    upsertProduct({ store, config, input: {
      id: 'sem-arquivo', name: 'Sem arquivo', active: true, priceCents: 1990,
    } }),
    /product_file_missing/,
  );
});

test('rolagem do Ver detalhes e da sacola corrigida no celular', () => {
  assert.ok(index.includes('correcao-rolagem-detalhes'));
  assert.ok(index.includes('html body #modal .panel{\n    display:block!important;overflow:visible!important;'));
  assert.ok(index.includes('html body #cart #cartFull:not([hidden])'));
  assert.ok(index.includes('ol li::before{content:none!important}'));
});

test('admin tem Voltar, descartar sem salvar e rascunho claros', () => {
  for (const trecho of ['id="backBtn"', '← Voltar', 'id="discardProduct"',
    '← Voltar sem salvar', 'id="saveDraft"', 'Salvar como rascunho',
    'Rascunho — oculto da vitrine', 'Publicar na vitrine',
    "if(b.classList.contains('add'))resetProduct()",'Já existe um áudio com esse nome na loja','O que você preencheu continua aqui']) {
    assert.ok(admin.includes(trecho), trecho);
  }
});
