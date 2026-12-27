import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import {
  listNewsletterSubscribers, subscribeNewsletter,
} from '../lib/domain.js';
import { accountHandler, adminProductsHandler, newsletterHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000, maxDownloads: 5, pixExpirationMinutes: 30,
  stripeExpirationMinutes: 60, seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function mockResponse() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

function ctxCom(store) {
  return {
    env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'y'.repeat(40) },
    config, store, payment: {}, email: {}, stripe: null,
  };
}

test('inscrição guarda nome, e-mail, data e idioma', async () => {
  const store = new MemoryStore();
  const agora = Date.parse('2026-12-27T23:00:00.000Z');
  const salva = await subscribeNewsletter({
    store,
    input: { name: '  Maria   Clara ', email: 'Maria@Exemplo.com', language: 'en', consent: true },
    now: agora,
  });
  assert.equal(salva.name, 'Maria Clara');
  assert.equal(salva.email, 'maria@exemplo.com');
  assert.equal(salva.language, 'en');
  assert.equal(salva.createdAt, '2026-12-27T23:00:00.000Z');

  const lista = await listNewsletterSubscribers(store);
  assert.equal(lista.length, 1);
  assert.deepEqual(
    { name: lista[0].name, email: lista[0].email, createdAt: lista[0].createdAt },
    { name: 'Maria Clara', email: 'maria@exemplo.com', createdAt: '2026-12-27T23:00:00.000Z' },
  );
});

test('e-mail repetido atualiza o nome sem duplicar e mantém a primeira data', async () => {
  const store = new MemoryStore();
  await subscribeNewsletter({
    store,
    input: { name: 'Maria', email: 'maria@exemplo.com', language: 'pt', consent: true },
    now: Date.parse('2026-12-20T12:00:00.000Z'),
  });
  await subscribeNewsletter({
    store,
    input: { name: 'Maria Clara Souza', email: 'MARIA@exemplo.com', language: 'es', consent: true },
    now: Date.parse('2026-12-27T12:00:00.000Z'),
  });
  const lista = await listNewsletterSubscribers(store);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].name, 'Maria Clara Souza');
  assert.equal(lista[0].language, 'es');
  assert.equal(lista[0].createdAt, '2026-12-20T12:00:00.000Z');
  assert.equal(lista[0].updatedAt, '2026-12-27T12:00:00.000Z');
});

test('validação recusa nome curto, e-mail inválido e falta de consentimento', async () => {
  const store = new MemoryStore();
  await assert.rejects(
    subscribeNewsletter({ store, input: { name: 'M', email: 'm@exemplo.com', consent: true } }),
    /invalid_name/,
  );
  await assert.rejects(
    subscribeNewsletter({ store, input: { name: 'Maria', email: 'sem-arroba', consent: true } }),
    /invalid_email/,
  );
  await assert.rejects(
    subscribeNewsletter({ store, input: { name: 'Maria', email: 'm@exemplo.com', consent: false } }),
    /consent_required/,
  );
  assert.equal((await listNewsletterSubscribers(store)).length, 0);

  // Pelo endpoint público também: inválido não salva nada.
  const res = mockResponse();
  await newsletterHandler({
    method: 'POST', url: '/api/account?action=newsletter', headers: {},
    body: { name: '', email: 'm@exemplo.com', consent: true },
  }, res, ctxCom(store));
  assert.equal(res.statusCode, 400);
  assert.equal((await listNewsletterSubscribers(store)).length, 0);
});

test('endpoint público salva e lista do Admin exige login e devolve nome/e-mail/data', async () => {
  const store = new MemoryStore();
  const ctx = ctxCom(store);

  const salva = mockResponse();
  await accountHandler({
    method: 'POST', url: '/api/account?action=newsletter', headers: {},
    body: { name: 'Ana Beatriz', email: 'ana@exemplo.com', language: 'pt', consent: true },
  }, salva, ctx);
  assert.equal(salva.statusCode, 201);
  assert.equal(salva.body.includes('ana@exemplo.com'), false);

  const negado = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=newsletter', headers: {},
  }, negado, ctx);
  assert.equal(negado.statusCode, 401);
  assert.equal(negado.body.includes('ana@exemplo.com'), false);

  const lista = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=newsletter',
    headers: { 'x-admin-password': 'senha-admin-teste' },
  }, lista, ctx);
  assert.equal(lista.statusCode, 200);
  const dados = JSON.parse(lista.body);
  assert.equal(dados.total, 1);
  assert.equal(dados.subscribers[0].name, 'Ana Beatriz');
  assert.equal(dados.subscribers[0].email, 'ana@exemplo.com');
  assert.ok(dados.subscribers[0].createdAt);
  assert.equal(/password|hash|senha/i.test(lista.body), false);
});

test('telas têm campo de nome, traduções e novidades dentro de Clientes', () => {
  assert.match(index, /id="newsName"/);
  assert.match(index, /\/api\/account\?action=newsletter/);
  assert.match(index, /Your name/);
  assert.match(index, /Tu nombre/);
  // A inscrição na Brevo continua existindo do mesmo jeito.
  assert.match(index, /NEWS_ACTION/);
  assert.match(index, /sibforms\.com/);

  // Sem aba separada: filtro e selinho dentro da aba Clientes.
  assert.doesNotMatch(admin, /tabBtnNovidades/);
  assert.doesNotMatch(admin, /tabNovidades/);
  assert.match(admin, /data-filtro-clientes="todas"/);
  assert.match(admin, /data-filtro-clientes="novidades"/);
  assert.match(admin, /data-filtro-clientes="sem-novidades"/);
  assert.match(admin, /Recebe novidades/);
  assert.match(admin, /Ainda não tem conta na loja/);
  assert.match(admin, /newsletterSubscribers/);
});

test('sem função nova: api/ fica no teto de 12 da Vercel gratuita', () => {
  const contar = (dir) => readdirSync(dir, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? contar(new URL(e.name + '/', dir)) : e.name.endsWith('.js') ? 1 : 0), 0);
  const total = contar(new URL('../api/', import.meta.url));
  assert.ok(total <= 12, 'api/ tem ' + total + ' funções');
});

test('aba Clientes cruza conta com inscrição e traz quem não tem conta', async () => {
  const store = new MemoryStore();
  const ctx = ctxCom(store);
  await store.putJson('system/accounts/ana.json', {
    id: 'ana', name: 'Ana Beatriz', email: 'ana@exemplo.com',
    createdAt: '2026-12-20T12:00:00.000Z', passwordHash: 'segredo',
  });
  await store.putJson('system/accounts/bia.json', {
    id: 'bia', name: 'Bia', email: 'bia@exemplo.com',
    createdAt: '2026-12-21T12:00:00.000Z', passwordHash: 'segredo',
  });
  await subscribeNewsletter({
    store, input: { name: 'Ana', email: 'ANA@exemplo.com', consent: true },
    now: Date.parse('2026-12-22T12:00:00.000Z'),
  });
  await subscribeNewsletter({
    store, input: { name: 'Carol Sem Conta', email: 'carol@exemplo.com', consent: true },
    now: Date.parse('2026-12-23T12:00:00.000Z'),
  });
  const res = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=customers',
    headers: { 'x-admin-password': 'senha-admin-teste' },
  }, res, ctx);
  assert.equal(res.statusCode, 200);
  const dados = JSON.parse(res.body);
  const ana = dados.customers.find((c) => c.email === 'ana@exemplo.com');
  const bia = dados.customers.find((c) => c.email === 'bia@exemplo.com');
  assert.equal(ana.newsletterSubscribed, true);
  assert.equal(ana.newsletterSubscribedAt, '2026-12-22T12:00:00.000Z');
  assert.equal(bia.newsletterSubscribed, false);
  assert.deepEqual(
    dados.newsletterSubscribers.map((p) => p.email).sort(),
    ['ana@exemplo.com', 'carol@exemplo.com'],
  );
  assert.equal(res.body.includes('segredo'), false);
});
