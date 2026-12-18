import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getCatalog, upsertProduct } from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const config = { seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024 };
const base = { priceCents: 2990, active: true, description: 'Desc', benefits: 'Um\nDois', usage: 'Fones.' };
const arquivo = { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 };
const capa = { pathname: 'products/covers/a.jpg', contentType: 'image/jpeg', sizeBytes: 8 };

async function setup() {
  const store = new MemoryStore({
    __files: {
      'products/a.mp3': { bytes: Buffer.alloc(10), contentType: 'audio/mpeg' },
      'products/covers/a.jpg': { bytes: Buffer.from('jpegdata'), contentType: 'image/jpeg' },
    },
  });
  await upsertProduct({
    store, config,
    input: { ...base, action: 'create', id: 'audio-a', name: 'Áudio A', file: arquivo, cover: capa },
  });
  return store;
}

test('editar só o preço, sem arquivo nem capa, mantém os atuais e não duplica', async () => {
  const store = await setup();
  const editado = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', priceCents: 2000 },
  });
  assert.equal(editado.id, 'audio-a');
  assert.equal(editado.priceCents, 2000);
  assert.equal(editado.file.pathname, 'products/a.mp3');
  assert.equal(editado.cover.pathname, 'products/covers/a.jpg');
  const catalog = await getCatalog(store, config);
  assert.equal(catalog.products.filter((p) => p.id === 'audio-a').length, 1);
  assert.equal(catalog.products.length, 1);
});

test('edição com ID inexistente não cria produto; cadastrar de novo com ID existente não duplica', async () => {
  const store = await setup();
  await assert.rejects(
    upsertProduct({
      store, config,
      input: { ...base, action: 'update', id: 'nao-existe', name: 'Fantasma', file: arquivo },
    }),
    /product_not_found/,
  );
  await assert.rejects(
    upsertProduct({
      store, config,
      input: { ...base, action: 'create', id: 'audio-a', name: 'Cópia', file: arquivo },
    }),
    /product_already_exists/,
  );
  const catalog = await getCatalog(store, config);
  assert.equal(catalog.products.length, 1);
  assert.equal(catalog.products[0].name, 'Áudio A');
});

test('cadastrar novo sem arquivo continua recusado', async () => {
  const store = await setup();
  await assert.rejects(
    upsertProduct({
      store, config,
      input: { ...base, action: 'create', id: 'audio-novo', name: 'Novo' },
    }),
    /invalid_file_path/,
  );
});

test('admin: editar é inequívoco, arquivo atual visível e salvar alcançável no celular', () => {
  for (const trecho of [
    'Editando: ',
    'não</strong> vira um produto novo e <strong>não duplica</strong>',
    'Arquivo atual mantido',
    'não precisa escolher o áudio de novo',
    'Capa atual mantida',
    'Trocar o arquivo (só se você quiser; vazio mantém o atual)',
    'Salvar alterações',
    "action: editando ? 'update' : 'create'",
    'const editando = Boolean(editandoId)',
    "$('productId').readOnly = true",
    'Cancelar edição e voltar para a lista',
    'product_not_found:',
    'product_already_exists:',
  ]) assert.ok(admin.includes(trecho), trecho);
  // Salvar fixo embaixo no celular, botões grandes de tocar.
  assert.match(admin, /\.save-bar\{position:sticky;bottom:0/);
  assert.match(admin, /\.prod-acoes button\{min-height:48px\}/);
  // Em edição, arquivo vazio não bloqueia: só bloqueia cadastro novo sem arquivo.
  assert.ok(admin.includes('if (!file && !jaExiste)'));
  assert.ok(admin.includes('const jaExiste = editando'));
});

test('minutagem e tipo salvam, editam sem arquivo e vão para o anúncio público', async () => {
  const { listPublicProducts } = await import('../lib/domain.js');
  const store = await setup();
  const editado = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', duration: '5min54', format: 'MP4' },
  });
  assert.equal(editado.duration, '5min54');
  assert.equal(editado.format, 'MP4');
  assert.equal(editado.file.pathname, 'products/a.mp3');
  // Editar de novo sem mandar os campos preserva minutagem/tipo.
  const deNovo = await upsertProduct({
    store, config,
    input: { ...base, action: 'update', id: 'audio-a', name: 'Áudio A', priceCents: 2500 },
  });
  assert.equal(deNovo.duration, '5min54');
  assert.equal(deNovo.format, 'MP4');
  const publicos = await listPublicProducts(store, config);
  assert.equal(publicos[0].duration, '5min54');
  assert.equal(publicos[0].format, 'MP4');
});

test('cadastrar com mesmo nome não duplica; produto antigo sem minutagem continua', async () => {
  const { listPublicProducts } = await import('../lib/domain.js');
  const store = await setup();
  await assert.rejects(
    upsertProduct({
      store, config,
      input: { ...base, action: 'create', id: 'outro-id', name: 'Áudio A', file: arquivo },
    }),
    /product_name_exists/,
  );
  const catalog = await getCatalog(store, config);
  assert.equal(catalog.products.length, 1);
  const publicos = await listPublicProducts(store, config);
  assert.equal(publicos[0].duration, '');
  assert.equal(publicos[0].format, '');
});

test('loja: card do admin sempre visível, com capa de verdade e minutagem/tipo', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(index.includes('var prontosVisiveis = desenharProntos()'));
  assert.ok(index.includes('box.hidden = visiveis.length === 0'));
  assert.ok(!index.includes('insertAdjacentHTML("afterbegin", window.__readyCardsHTML)'));
  assert.ok(index.includes('p.coverUrl'));
  assert.ok(index.includes('[p.duration, p.format].filter(Boolean).join(" · ")'));
  assert.ok(admin.includes('Duração / minutagem'));
  assert.ok(admin.includes('Tipo / formato'));
  assert.ok(admin.includes('data-fmt-chip="MP4"'));
  assert.ok(admin.includes("duration: $('duration').value.trim()"));
  assert.ok(admin.includes('Já existe um áudio com esse mesmo nome na loja'));
});
