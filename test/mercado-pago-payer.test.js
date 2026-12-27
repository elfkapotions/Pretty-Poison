import assert from 'node:assert/strict';
import test from 'node:test';
import { MercadoPagoPayment, createPaymentAdapter } from '../lib/mercado-pago.js';

const order = {
  id: 'pedido-1', totalCents: 1999,
  customer: { name: 'Maria Clara', email: 'maria@exemplo.com' },
};
const okBody = {
  id: 'ORD1', status: 'action_required', total_amount: '19.99',
  transactions: { payments: [{ id: 'PAY1', status: 'pending', payment_method: { qr_code: 'codigo-pix' } }] },
};
function fetchSimulado(respostas, chamadas) {
  return async (url, opts) => {
    chamadas.push({ url, body: JSON.parse(opts.body), key: opts.headers['x-idempotency-key'] });
    const r = respostas.shift();
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  };
}

test('payer é o e-mail da loja: MP avisa a loja, cliente só recebe o da Pretty Poison', async () => {
  const chamadas = [];
  const mp = new MercadoPagoPayment({
    accessToken: 'token-teste', storePayerEmail: 'prettypoisoncontact@gmail.com',
    fetchFn: fetchSimulado([{ status: 201, body: okBody }], chamadas),
  });
  const pix = await mp.createPixOrder({ order, idempotencyKey: 'pedido-1' });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].body.payer.email, 'prettypoisoncontact@gmail.com');
  assert.equal(chamadas[0].body.payer.first_name, 'Maria');
  assert.equal(pix.payerEmailSource, 'store');
  assert.equal(pix.qrCode, 'codigo-pix');
});

test('se o MP recusar o e-mail da loja, repete na hora com o e-mail da cliente', async () => {
  const chamadas = [];
  const mp = new MercadoPagoPayment({
    accessToken: 'token-teste', storePayerEmail: 'prettypoisoncontact@gmail.com',
    fetchFn: fetchSimulado([
      { status: 400, body: { message: 'payer email igual ao recebedor' } },
      { status: 201, body: okBody },
    ], chamadas),
  });
  const pix = await mp.createPixOrder({ order, idempotencyKey: 'pedido-1' });
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[1].body.payer.email, 'maria@exemplo.com');
  assert.equal(chamadas[1].body.payer.first_name, 'Maria');
  assert.notEqual(chamadas[1].key, chamadas[0].key);
  assert.equal(pix.payerEmailSource, 'customer_fallback');
});

test('erro 5xx não duplica a order e sem e-mail da loja usa o da cliente', async () => {
  const chamadas = [];
  const mp = new MercadoPagoPayment({
    accessToken: 'token-teste', storePayerEmail: 'prettypoisoncontact@gmail.com',
    fetchFn: fetchSimulado([{ status: 500, body: {} }], chamadas),
  });
  await assert.rejects(mp.createPixOrder({ order, idempotencyKey: 'pedido-1' }));
  assert.equal(chamadas.length, 1);

  const chamadas2 = [];
  const mp2 = new MercadoPagoPayment({
    accessToken: 'token-teste',
    fetchFn: fetchSimulado([{ status: 201, body: okBody }], chamadas2),
  });
  const pix = await mp2.createPixOrder({ order, idempotencyKey: 'pedido-1' });
  assert.equal(chamadas2[0].body.payer.email, 'maria@exemplo.com');
  assert.equal(pix.payerEmailSource, 'customer');
});

test('adapter usa EMAIL_FROM como e-mail da loja', () => {
  const mp = createPaymentAdapter({
    MERCADO_PAGO_ACCESS_TOKEN: 'token-teste',
    EMAIL_FROM: 'prettypoisoncontact@gmail.com',
  });
  assert.equal(mp.storePayerEmail, 'prettypoisoncontact@gmail.com');
});
