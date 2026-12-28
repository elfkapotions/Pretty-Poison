import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { MemoryStore } from '../lib/store.js';
import { subscribeNewsletter, accountPath } from '../lib/domain.js';
import { adminProductsHandler } from '../lib/handlers.js';

const config = { tokenSecret: 'x'.repeat(40), seedTestProduct: false };
const env = { ADMIN_PASSWORD: 'senha-admin-teste-123' };

function mockRes() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = b || ''; },
  };
}

test('clientes: UMA listagem só, selinho de novidades e cache curto', async () => {
  const store = new MemoryStore();
  await store.putJson(accountPath('ana@exemplo.com'), {
    id: 'a1', name: 'Ana', email: 'ana@exemplo.com', createdAt: '2026-12-27T10:00:00Z',
  });
  await store.putJson(accountPath('bia@exemplo.com'), {
    id: 'a2', name: 'Bia', email: 'bia@exemplo.com', createdAt: '2026-12-27T11:00:00Z',
  });
  await store.putJson('system/orders/o1.json', {
    id: 'o1', status: 'paid', paidAt: '2026-12-27T12:00:00Z', totalCents: 99,
    customer: { name: 'Ana', email: 'ana@exemplo.com' },
    items: [{ productId: 'teste', name: 'Produto Teste', priceCents: 99 }],
  });
  await subscribeNewsletter({ store, input: { name: 'Ana', email: 'ana@exemplo.com', consent: true, language: 'pt' } });
  await subscribeNewsletter({ store, input: { name: 'Cris Sem Conta', email: 'cris@exemplo.com', consent: true, language: 'pt' } });

  let listagens = 0;
  const orig = store.listJsonPaths.bind(store);
  store.listJsonPaths = async (p) => { listagens += 1; assert.equal(p, 'system/'); return orig(p); };

  const ctx = { store, config, env };
  const req = () => ({
    method: 'GET', url: '/api/admin/products?action=customers',
    headers: { 'x-admin-password': env.ADMIN_PASSWORD },
  });
  const res1 = mockRes();
  await adminProductsHandler(req(), res1, ctx);
  assert.equal(res1.statusCode, 200, res1.body);
  const dados = JSON.parse(res1.body);
  assert.equal(listagens, 1, 'uma listagem só por tela');
  assert.equal(dados.customers.length, 2);
  const ana = dados.customers.find((c) => c.email === 'ana@exemplo.com');
  const bia = dados.customers.find((c) => c.email === 'bia@exemplo.com');
  assert.equal(ana.newsletterSubscribed, true);
  assert.equal(ana.purchases.length, 1);
  assert.equal(bia.newsletterSubscribed, false);
  assert.equal(dados.newsletterSubscribers.length, 2);

  // Reabrir a aba dentro do cache não gasta outra listagem.
  const res2 = mockRes();
  await adminProductsHandler(req(), res2, ctx);
  assert.equal(res2.statusCode, 200);
  assert.equal(listagens, 1, 'cache curto sem nova listagem');
});

test('admin tem filtro Todas/Novidades/Sem novidades e selinho', () => {
  const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /data-filtro-clientes="todas"/);
  assert.match(admin, /data-filtro-clientes="novidades"/);
  assert.match(admin, /data-filtro-clientes="sem-novidades"/);
  assert.match(admin, /✉ Recebe novidades/);
  assert.match(admin, /Ainda não tem conta na loja/);
  assert.doesNotMatch(admin, /blobCheck|Espaço da loja/);
});
