import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  accountPath, grantProductToCustomer, listCustomerCollection, setCustomerAdminHidden,
} from '../lib/domain.js';
import { adminProductsHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000, maxDownloads: 5, pixExpirationMinutes: 30,
  seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};

function mockResponse() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

async function lojaComCliente() {
  const store = new MemoryStore();
  await store.putJson('system/catalog.json', {
    version: 1,
    products: [{
      id: 'banho', kind: 'ready', name: 'Banho de Vênus', priceCents: 1999, active: true,
      file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 10 },
    }],
  });
  const account = {
    id: 'cus_1', name: 'Cliente', email: 'c@exemplo.com',
    emailVerifiedAt: new Date().toISOString(), createdAt: new Date().toISOString(),
  };
  await store.putJson(accountPath(account.email), account);
  return { store, account };
}

test('dona adiciona áudio à conta da cliente sem cobrança e entra na coleção', async () => {
  const { store, account } = await lojaComCliente();
  const { order } = await grantProductToCustomer({
    store, config, email: 'C@exemplo.com', productId: 'banho',
  });
  assert.equal(order.status, 'paid');
  assert.equal(order.totalCents, 0);
  assert.equal(order.grantedByAdmin, true);
  assert.equal(order.paymentMethod, 'manual');
  const colecao = await listCustomerCollection({ store, account });
  assert.equal(colecao.length, 1);
  assert.equal(colecao[0].productId, 'banho');
  // Não duplica quem já tem.
  await assert.rejects(
    grantProductToCustomer({ store, config, email: account.email, productId: 'banho' }),
    /already_owned/,
  );
  await assert.rejects(
    grantProductToCustomer({ store, config, email: 'ninguem@exemplo.com', productId: 'banho' }),
    /customer_not_found/,
  );
});

test('endpoint grant exige senha do Admin e aba Clientes tem o botão', async () => {
  const { store } = await lojaComCliente();
  const ctx = {
    env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'y'.repeat(40) },
    config, store, payment: {}, email: {},
  };
  const denied = mockResponse();
  await adminProductsHandler({
    method: 'POST', url: '/api/admin/products', headers: {},
    body: { action: 'grant', email: 'c@exemplo.com', productId: 'banho' },
  }, denied, ctx);
  assert.equal(denied.statusCode, 401);

  const ok = mockResponse();
  await adminProductsHandler({
    method: 'POST', url: '/api/admin/products',
    headers: { 'x-admin-password': 'senha-admin-teste' },
    body: { action: 'grant', email: 'c@exemplo.com', productId: 'banho' },
  }, ok, ctx);
  assert.equal(ok.statusCode, 201);
  assert.equal(JSON.parse(ok.body).granted, true);

  const clientes = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=customers',
    headers: { 'x-admin-password': 'senha-admin-teste' },
  }, clientes, ctx);
  const [cliente] = JSON.parse(clientes.body).customers;
  assert.equal(cliente.purchases.length, 1);
  assert.equal(cliente.purchases[0].manual, true);
  assert.deepEqual(cliente.purchases[0].productIds, ['banho']);
  assert.ok(!clientes.body.includes('passwordHash'));

  assert.ok(admin.includes('♡ Adicionar áudio'));
  assert.ok(admin.includes("action: 'grant'"));
  assert.ok(admin.includes('adicionado por você'));
});

test('apagar do histórico só oculta: conta, acesso e coleção continuam', async () => {
  const { store, account } = await lojaComCliente();
  await grantProductToCustomer({ store, config, email: account.email, productId: 'banho' });
  const hidden = await setCustomerAdminHidden({ store, email: account.email, hidden: true });
  assert.equal(hidden.hidden, true);
  // Conta continua existindo e a coleção continua com o áudio.
  const salva = await store.getJson(accountPath(account.email));
  assert.ok(salva.adminHiddenAt);
  assert.equal((await listCustomerCollection({ store, account: salva })).length, 1);
  // Desfazer traz de volta.
  await setCustomerAdminHidden({ store, email: account.email, hidden: false });
  assert.equal((await store.getJson(accountPath(account.email))).adminHiddenAt, null);
  assert.ok(admin.includes('Apagar do histórico'));
  assert.ok(admin.includes("action: cliente.hidden ? 'unhide-customer' : 'hide-customer'"));
  assert.ok(!admin.includes('Remover cliente'));
});

test('resumo de vendas conta só compras pagas reais e acha o áudio que mais vende', async () => {
  const store = new MemoryStore();
  const agora = new Date().toISOString();
  const pedido = (id, items, totalCents, extra = {}) => store.putJson(`system/orders/${id}.json`, {
    id, status: 'paid', totalCents, currency: 'BRL',
    customer: { name: 'Cliente', email: 'c@exemplo.com' },
    items, paidAt: agora, createdAt: agora, ...extra,
  });
  await pedido('ord_1', [{ productId: 'banho', name: 'Banho de Vênus', priceCents: 1999 }], 1999);
  await pedido('ord_2', [{ productId: 'banho', name: 'Banho de Vênus', priceCents: 1999 }], 1999);
  await pedido('ord_3', [{ productId: 'dream', name: 'Dream Body', priceCents: 1499 }], 1499);
  // Presente manual e pedido pendente não contam como venda.
  await pedido('ord_4', [{ productId: 'dream', name: 'Dream Body', priceCents: 0 }], 0,
    { grantedByAdmin: true, paymentMethod: 'manual' });
  await store.putJson('system/orders/ord_5.json', {
    id: 'ord_5', status: 'pending', totalCents: 9999,
    customer: { name: 'Cliente', email: 'c@exemplo.com' },
    items: [{ productId: 'dream', name: 'Dream Body', priceCents: 9999 }],
    createdAt: agora,
  });
  const ctx = {
    env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'y'.repeat(40) },
    config, store, payment: {}, email: {},
  };
  const denied = mockResponse();
  await adminProductsHandler({ method: 'GET', url: '/api/admin/products?action=sales', headers: {} }, denied, ctx);
  assert.equal(denied.statusCode, 401);

  const ok = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=sales',
    headers: { 'x-admin-password': 'senha-admin-teste' },
  }, ok, ctx);
  assert.equal(ok.statusCode, 200);
  const dados = JSON.parse(ok.body);
  assert.equal(dados.today.totalCents, 1999 + 1999 + 1499);
  assert.equal(dados.today.sales, 3);
  assert.equal(dados.week.totalCents, dados.today.totalCents);
  assert.equal(dados.month.totalCents, dados.today.totalCents);
  assert.equal(dados.bestSeller.productId, 'banho');
  assert.equal(dados.bestSeller.quantity, 2);
  assert.equal(dados.bestSeller.totalCents, 3998);
  assert.ok(admin.includes('id="buscaCliente"'));
  assert.ok(admin.includes('Buscar cliente por nome ou e-mail'));
  assert.ok(admin.includes('id="tabBtnVendas"'));
  assert.ok(admin.includes('Áudio que mais vende'));
});
