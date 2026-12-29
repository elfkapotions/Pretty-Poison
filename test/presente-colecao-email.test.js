import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { accountPath, grantProductToCustomer } from '../lib/domain.js';
import { createEmailAdapter } from '../lib/email.js';
import { MemoryStore } from '../lib/store.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const config = { tokenSecret: 'x'.repeat(40), seedTestProduct: false };

async function loja() {
  const store = new MemoryStore();
  await store.putJson('system/catalog.json', { version: 1, products: [{
    id: 'banho', kind: 'ready', name: 'Banho de Vênus', priceCents: 1999, active: true,
    file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 10 },
  }] });
  const account = { id: 'cus_1', name: 'Cliente', email: 'c@exemplo.com',
    emailVerifiedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
  await store.putJson(accountPath(account.email), account);
  return { store, account };
}

function adapterCapturando() {
  const enviados = [];
  const email = createEmailAdapter(
    { BREVO_API_KEY: 'chave-teste', EMAIL_FROM: 'loja@exemplo.com', PUBLIC_BASE_URL: 'https://prettypoison.vercel.app' },
    async (url, options) => { enviados.push(JSON.parse(options.body)); return { ok: true, status: 201 }; },
  );
  return { email, enviados };
}

test('presente guarda quem presenteou; sem nome não adiciona', async () => {
  const { store, account } = await loja();
  await assert.rejects(
    grantProductToCustomer({ store, config, email: account.email, productId: 'banho', gift: true }),
    /gift_from_required/,
  );
  const { order } = await grantProductToCustomer({
    store, config, email: account.email, productId: 'banho', gift: true, giftFrom: '  Maria   Clara ',
  });
  assert.equal(order.gift, true);
  assert.equal(order.giftFrom, 'Maria Clara');
});

test('e-mail de presente leva nome de quem presenteou, sem notinha para a presenteada', async () => {
  const { store, account } = await loja();
  const { order } = await grantProductToCustomer({
    store, config, email: account.email, productId: 'banho', gift: true, giftFrom: 'Maria Clara',
  });
  const { email, enviados } = adapterCapturando();
  const r = await email.sendAudioGranted({
    order, collectionUrl: 'https://prettypoison.vercel.app/colecao.html',
    coverUrl: 'https://prettypoison.vercel.app/capa/banho.png',
  });
  assert.equal(r.sent, true);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].subject, /presente de Maria Clara/);
  assert.match(enviados[0].htmlContent, /Maria Clara<\/strong> te enviou um presente/); assert.doesNotMatch(enviados[0].htmlContent, /pensou em você/);
  assert.doesNotMatch(enviados[0].htmlContent, /Presenteado por|Resumo do pedido|R\$/);
  assert.match(enviados[0].htmlContent, /Banho de Vênus/);
  assert.match(enviados[0].htmlContent, /Abrir minha coleção/);
  assert.doesNotMatch(enviados[0].textContent, /Presenteado por|Resumo do pedido/);
});

test('e-mail normal avisa áudio novo na coleção, sem presente', async () => {
  const { store, account } = await loja();
  const { order } = await grantProductToCustomer({
    store, config, email: account.email, productId: 'banho',
  });
  assert.equal(order.gift, undefined);
  const { email, enviados } = adapterCapturando();
  await email.sendAudioGranted({ order, collectionUrl: 'https://prettypoison.vercel.app/colecao.html' });
  assert.match(enviados[0].subject, /Novo áudio na sua coleção/);
  assert.doesNotMatch(enviados[0].htmlContent, /Presenteado por/);
  assert.match(enviados[0].htmlContent, /Adicionado à sua coleção/);
});

test('Admin tem opção presente com nome de quem presenteou', () => {
  assert.match(admin, /É presente de outra pessoa/);
  assert.match(admin, /Nome de quem presenteou/);
  assert.match(admin, /gift,giftFrom/);
  assert.match(admin, /Presenteado por/);
});
