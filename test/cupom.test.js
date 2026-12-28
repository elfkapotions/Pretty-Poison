import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createCheckout, previewCoupon, upsertCoupon, setCouponActive, deleteCoupon,
} from '../lib/domain.js';
import { adminProductsHandler, checkoutHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40), downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000, maxDownloads: 5, pixExpirationMinutes: 30,
  stripeExpirationMinutes: 60, seedTestProduct: false, maxFileBytes: 250 * 1024 * 1024,
};
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const checkout = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function mockResponse() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

async function loja() {
  const store = new MemoryStore();
  await store.putJson('system/catalog.json', {
    version: 1,
    products: [{
      id: 'banho', kind: 'ready', name: 'Banho de Vênus', priceCents: 2000, active: true,
      file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 10 },
    }],
  });
  return store;
}
const pixFake = {
  async createPixOrder() {
    return { providerOrderId: 'mp_1', providerPaymentId: 'pay_1', status: 'pending', qrCode: 'qr', qrCodeBase64: '', ticketUrl: 'https://exemplo.invalid' };
  },
};
const cliente = { name: 'Cliente Teste', email: 'c@exemplo.com' };

test('cupom ativo de % desconta no servidor e total nunca zera', async () => {
  const store = await loja();
  await upsertCoupon({ store, input: { code: 'pretty10', type: 'percent', value: 10, active: true } });
  const preview = await previewCoupon({ store, code: 'PRETTY10', subtotalCents: 2000 });
  assert.equal(preview.valid, true);
  assert.equal(preview.discountCents, 200);
  assert.equal(preview.totalCents, 1800);

  const { order } = await createCheckout({
    store, payment: pixFake, stripe: null, config, customer: cliente,
    itemIds: ['banho'], couponCode: 'pretty10',
  });
  assert.equal(order.subtotalCents, 2000);
  assert.equal(order.discountCents, 200);
  assert.equal(order.totalCents, 1800);
  assert.equal(order.couponCode, 'PRETTY10');

  await upsertCoupon({ store, input: { code: 'TUDO', type: 'percent', value: 100, active: true } });
  const teto = await previewCoupon({ store, code: 'TUDO', subtotalCents: 2000 });
  assert.equal(teto.totalCents, 100);
});

test('cupom inativo, expirado, esgotado e inexistente não desconta', async () => {
  const store = await loja();
  await upsertCoupon({ store, input: { code: 'OFF', type: 'percent', value: 10, active: false } });
  assert.equal((await previewCoupon({ store, code: 'OFF', subtotalCents: 2000 })).reason, 'inactive');
  await setCouponActive({ store, code: 'OFF', active: true });
  assert.equal((await previewCoupon({ store, code: 'OFF', subtotalCents: 2000 })).valid, true);

  await upsertCoupon({
    store,
    input: { code: 'VELHO', type: 'fixed', value: 500, active: true, expiresAt: '2020-01-01T00:00:00Z' },
  });
  assert.equal((await previewCoupon({ store, code: 'VELHO', subtotalCents: 2000 })).reason, 'expired');
  assert.equal((await previewCoupon({ store, code: 'NADA', subtotalCents: 2000 })).reason, 'not_found');

  await upsertCoupon({ store, input: { code: 'UM', type: 'fixed', value: 500, active: true, maxUses: 1 } });
  await createCheckout({
    store, payment: pixFake, stripe: null, config, customer: cliente,
    itemIds: ['banho'], couponCode: 'UM',
  });
  assert.equal((await previewCoupon({ store, code: 'UM', subtotalCents: 2000 })).reason, 'exhausted');
  await assert.rejects(
    createCheckout({
      store, payment: pixFake, stripe: null, config, customer: cliente,
      itemIds: ['banho'], couponCode: 'UM',
    }),
    /coupon_exhausted/,
  );
  // Sem cupom a compra segue normal.
  const { order } = await createCheckout({
    store, payment: pixFake, stripe: null, config, customer: cliente, itemIds: ['banho'],
  });
  assert.equal(order.totalCents, 2000);
  await deleteCoupon({ store, code: 'UM' });
  assert.equal((await previewCoupon({ store, code: 'UM', subtotalCents: 2000 })).reason, 'not_found');
});

test('endpoints de cupom do Admin exigem senha e telas têm o campo', async () => {
  const store = await loja();
  const ctx = {
    env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'y'.repeat(40) },
    config, store, payment: pixFake, email: {}, stripe: null,
  };
  const negado = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=coupons', headers: {},
  }, negado, ctx);
  assert.equal(negado.statusCode, 401);

  const criado = mockResponse();
  await adminProductsHandler({
    method: 'POST', url: '/api/admin/products',
    headers: { 'x-admin-password': 'senha-admin-teste' },
    body: { action: 'coupon-save', coupon: { code: 'PRETTY10', type: 'percent', value: 10, active: true } },
  }, criado, ctx);
  assert.equal(criado.statusCode, 201);

  const previa = mockResponse();
  await checkoutHandler({
    method: 'POST', url: '/api/checkout', headers: {},
    body: { action: 'preview-coupon', itemIds: ['banho'], couponCode: 'pretty10' },
  }, previa, ctx);
  assert.equal(previa.statusCode, 200);
  assert.equal(JSON.parse(previa.body).coupon.discountCents, 200);

  assert.match(admin, /data-page="coupons"/);
  assert.match(admin, /coupon-save/);
  assert.match(checkout, /cupomForm/);
  assert.match(checkout, /Have a coupon\?/);
  assert.match(checkout, /¿Tienes un cupón\?/);
  assert.match(index, /cupForm/);
  assert.match(index, /grid-area:cupom/);
});
