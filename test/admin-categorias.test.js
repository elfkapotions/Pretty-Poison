import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getCatalog, listPublicProducts, upsertProduct, PRODUCT_CATEGORIES } from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const config = { seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024 };
const base = { priceCents: 2990, description: 'Desc', benefits: 'Um\nDois', usage: 'Fones.' };
const arquivo = { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 };

function storeComArquivo() {
  return new MemoryStore({
    __files: { 'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' } },
  });
}

test('categorias são as da vitrine, uma por áudio', () => {
  assert.deepEqual(PRODUCT_CATEGORIES,
    ['Paixão', 'Prosperidade', 'Glamour', 'Mentalidade', 'Beleza', 'Outros']);
});

test('salvar novo com categoria já nasce disponível e a categoria vai para a loja', async () => {
  const store = storeComArquivo();
  const criado = await upsertProduct({
    store, config,
    input: { ...base, action: 'create', id: 'banho', name: 'Banho de Vênus', category: 'Beleza', file: arquivo },
  });
  assert.equal(criado.category, 'Beleza');
  assert.equal(criado.active, true);
  const publicos = await listPublicProducts(store, config);
  assert.equal(publicos.length, 1);
  assert.equal(publicos[0].category, 'Beleza');
});

test('editar sem arquivo troca a categoria sem duplicar; sem mandar, preserva', async () => {
  const store = storeComArquivo();
  await upsertProduct({
    store, config,
    input: { ...base, action: 'create', id: 'audio-a', name: 'Áudio A', file: arquivo },
  });
  // Produto antigo sem categoria: continua público (aparece em Todos).
  let publicos = await listPublicProducts(store, config);
  assert.equal(publicos[0].category, '');
  const editado = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', category: 'Glamour' },
  });
  assert.equal(editado.category, 'Glamour');
  assert.equal(editado.file.pathname, 'products/a.mp3');
  const deNovo = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', priceCents: 2000 },
  });
  assert.equal(deNovo.category, 'Glamour');
  // Limpar a categoria de propósito também funciona.
  const limpo = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', category: '' },
  });
  assert.equal(limpo.category, '');
  const catalog = await getCatalog(store, config);
  assert.equal(catalog.products.length, 1);
  publicos = await listPublicProducts(store, config);
  assert.equal(publicos.length, 1);
});

test('categoria que não existe na loja é recusada', async () => {
  const store = storeComArquivo();
  await assert.rejects(
    upsertProduct({
      store, config,
      input: { ...base, action: 'create', id: 'audio-x', name: 'Áudio X', category: 'Inventada', file: arquivo },
    }),
    /invalid_category/,
  );
});

test('admin tem campo de categoria tocável e lista mostra a categoria', () => {
  for (const trecho of [
    'Categoria na loja (toca para escolher)',
    'data-cat-chip="Paixão"', 'data-cat-chip="Prosperidade"', 'data-cat-chip="Glamour"',
    'data-cat-chip="Mentalidade"', 'data-cat-chip="Beleza"', 'data-cat-chip="Outros"',
    'data-cat-chip=""', 'Sem categoria',
    'categoriaSelecionada = p.category || \'\'',
    'category: categoriaSelecionada',
    "'categoria: ' + p.category",
    "'sem categoria'",
    'invalid_category:',
  ]) assert.ok(admin.includes(trecho), trecho);
});

test('vitrine filtra e conta produtos do admin pela categoria', () => {
  // Contagem dos chips soma cards fixos + produtos do admin.
  assert.ok(index.includes('prontos.filter(function(p){ return p.category === c })'));
  assert.ok(index.includes('atualizarContagens()'));
  // Card do admin aparece em Todos e na categoria dele, sem sumir ao trocar.
  assert.ok(index.includes('filtro === "Todos" || p.category === filtro'));
  assert.ok(index.includes('var prontosVisiveis = desenharProntos()'));
  assert.ok(index.includes('prontos = produtos'));
  // Sem categoria (produto antigo) só entra em Todos.
  assert.ok(!index.includes('p.category === "Outros"'));
});
