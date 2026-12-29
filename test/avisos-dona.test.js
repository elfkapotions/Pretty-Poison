import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmailAdapter } from '../lib/email.js';
import { accountRegisterHandler, adminProductsHandler } from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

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

test('avisos da dona vão para o e-mail oficial com nome, produto e valor', async () => {
  const sent = [];
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-teste', EMAIL_FROM: 'loja@exemplo.com',
    EMAIL_FROM_NAME: 'Pretty Poison', PUBLIC_BASE_URL: 'https://loja.exemplo',
  }, async (url, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, status: 201 };
  });
  await adapter.sendOwnerNewAccount({ account: { name: 'Cliente', email: 'c@exemplo.com' } });
  await adapter.sendOwnerOrderPaid({ order: {
    id: 'ord_aviso_dona', currency: 'BRL',
    customer: { name: 'Cliente', email: 'c@exemplo.com' },
    items: [{ name: 'Banho de Vênus' }], totalCents: 1799, discountCents: 200,
    couponCode: 'DESEJO10', paymentMethod: 'pix',
    paidAt: '2026-12-29T05:47:00.000Z', createdAt: '2026-12-29T05:40:00.000Z',
  } });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to[0].email, 'prettypoisoncontact@gmail.com');
  assert.match(sent[0].textContent, /c@exemplo\.com/);
  assert.equal(sent[1].to[0].email, 'prettypoisoncontact@gmail.com');
  assert.match(sent[1].subject, /compra de pronta entrega paga/);
  assert.match(sent[1].textContent, /Banho de Vênus/);
  assert.match(sent[1].textContent, /17,99/);
  // Notinha fiscal completa no aviso da dona, sem faltar nada.
  for (const trecho of [/Resumo do pedido/i, /Cliente: Cliente/, /E-mail: c@exemplo\.com/,
    /Data:/, /Horário:/, /Subtotal: R\$\s?19,99/, /Cupom: DESEJO10/,
    /Desconto: −R\$\s?2,00/, /Total: R\$\s?17,99/, /Pagamento: Pix/, /Status: Pago ✓/]) {
    assert.match(sent[1].textContent, trecho);
  }
  assert.match(sent[1].htmlContent, /border-radius:0;width:64px/); // fitinha quadrada
});

test('cadastro avisa a dona e events exige senha e não expõe segredos', async () => {
  const store = new MemoryStore();
  await store.putJson('system/orders/ord_1.json', {
    id: 'ord_1', status: 'paid', totalCents: 1999, currency: 'BRL',
    customer: { name: 'Cliente', email: 'c@exemplo.com' },
    items: [{ name: 'Banho de Vênus', filePathname: 'products/segredo.mp4' }],
    paidAt: new Date().toISOString(), createdAt: new Date().toISOString(),
  });
  let ownerNotices = 0;
  const ctx = {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo', ADMIN_PASSWORD: 'senha-admin-teste', TOKEN_SECRET: 'y'.repeat(40) },
    config, store, payment: {},
    email: {
      enabled: true,
      async sendAccountConfirmation() { return { sent: true }; },
      async sendOwnerNewAccount() { ownerNotices += 1; return { sent: true }; },
    },
  };
  const registerRes = mockResponse();
  await accountRegisterHandler({
    method: 'POST', url: '/api/account?action=register',
    headers: { host: 'loja.exemplo', origin: 'https://loja.exemplo' },
    body: { name: 'Cliente', email: 'c@exemplo.com', password: 'senha-segura' },
    socket: { remoteAddress: '10.0.0.9' },
  }, registerRes, ctx);
  assert.equal(registerRes.statusCode, 201);
  assert.equal(ownerNotices, 1);

  const denied = mockResponse();
  await adminProductsHandler({ method: 'GET', url: '/api/admin/products?action=events', headers: {} }, denied, ctx);
  assert.equal(denied.statusCode, 401);

  const ok = mockResponse();
  await adminProductsHandler({
    method: 'GET', url: '/api/admin/products?action=events',
    headers: { 'x-admin-password': 'senha-admin-teste' },
  }, ok, ctx);
  assert.equal(ok.statusCode, 200);
  const { events } = JSON.parse(ok.body);
  assert.deepEqual(events.map((e) => e.type).sort(), ['account_created', 'order_paid']);
  assert.doesNotMatch(ok.body, /passwordHash|segredo\.mp4|emailVerification/);
});
