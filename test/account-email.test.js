import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountPath, confirmEmailVerification, createCollectionDownload,
  listCustomerCollection, registerAccount,
} from '../lib/domain.js';
import { createEmailAdapter } from '../lib/email.js';
import {
  accountConfirmEmailHandler, accountRegisterHandler,
  accountResendConfirmationHandler,
} from '../lib/handlers.js';
import { MemoryStore } from '../lib/store.js';

const config = {
  tokenSecret: 'x'.repeat(40),
  downloadTtlMs: 72 * 3600_000,
  signedUrlTtlMs: 15 * 60_000,
  maxDownloads: 5,
  pixExpirationMinutes: 30,
  seedTestProduct: false,
  maxFileBytes: 250 * 1024 * 1024,
};

function mockResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = body; },
  };
}

function request(body, ip) {
  return {
    method: 'POST',
    headers: { host: 'loja.exemplo', origin: 'https://loja.exemplo' },
    body,
    socket: { remoteAddress: ip },
  };
}

function context(store, email) {
  return {
    env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://loja.exemplo' },
    config,
    store,
    payment: {},
    email,
  };
}

test('cadastro envia confirmação uma vez, bloqueia coleção e boas-vindas saem uma vez', async () => {
  const store = new MemoryStore();
  await store.putJson('system/orders/ord_anterior.json', {
    id: 'ord_anterior',
    status: 'paid',
    customer: { name: 'Cliente', email: 'nova@exemplo.com' },
    items: [{
      productId: 'arquivo-teste', name: 'Arquivo de teste', priceCents: 100,
      filePathname: 'products/arquivo-teste.mov',
    }],
    paidAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  });
  let confirmations = 0;
  let welcomes = 0;
  let confirmationUrl = '';
  const ctx = context(store, {
    enabled: true,
    async sendAccountConfirmation({ confirmationUrl: url }) {
      confirmations += 1;
      confirmationUrl = url;
      return { sent: true };
    },
    async sendWelcome() {
      welcomes += 1;
      return { sent: true };
    },
  });

  const registerRes = mockResponse();
  await accountRegisterHandler(request({
    name: 'Cliente', email: 'nova@exemplo.com', password: 'senha-segura',
  }, '10.0.0.1'), registerRes, ctx);
  assert.equal(registerRes.statusCode, 201);
  assert.equal(JSON.parse(registerRes.body).account.emailVerified, false);
  assert.equal(confirmations, 1);

  const token = new URL(confirmationUrl).searchParams.get('confirm');
  assert.ok(token.length >= 32);
  assert.equal(JSON.stringify([...store.map.values()]).includes(token), false);

  const account = await store.getJson(accountPath('nova@exemplo.com'));
  assert.deepEqual(await listCustomerCollection({ store, account }), []);
  await assert.rejects(createCollectionDownload({
    store, config, account, orderId: 'ord_anterior', productId: 'arquivo-teste',
  }), /email_not_verified/);

  const confirmRes = mockResponse();
  await accountConfirmEmailHandler(request({ token }, '10.0.0.1'), confirmRes, ctx);
  assert.equal(confirmRes.statusCode, 200);
  assert.equal(JSON.parse(confirmRes.body).status, 'confirmed');
  assert.equal(JSON.parse(confirmRes.body).account.emailVerified, true);
  assert.equal(welcomes, 1);

  const againRes = mockResponse();
  await accountConfirmEmailHandler(request({ token }, '10.0.0.1'), againRes, ctx);
  assert.equal(againRes.statusCode, 200);
  assert.equal(JSON.parse(againRes.body).status, 'already_confirmed');
  assert.equal(welcomes, 1);
});

test('token inválido ou expirado não confirma nem envia boas-vindas', async () => {
  const store = new MemoryStore();
  const old = Date.now() - 25 * 3600_000;
  const { account, verificationToken } = await registerAccount({
    store, config, name: 'Cliente', email: 'expirada@exemplo.com',
    password: 'senha-segura', now: old,
  });
  await assert.rejects(
    confirmEmailVerification({ store, token: 'token-invalido-com-mais-de-trinta-e-dois' }),
    /confirmation_invalid/,
  );
  await assert.rejects(
    confirmEmailVerification({ store, token: verificationToken }),
    /confirmation_expired/,
  );
  const stored = await store.getJson(accountPath(account.email));
  assert.equal(stored.emailVerifiedAt, null);
  assert.equal(stored.welcomeEmailSentAt, null);
});

test('reenvio é genérico, respeita espera e invalida o link anterior', async () => {
  const store = new MemoryStore();
  const urls = [];
  const ctx = context(store, {
    enabled: true,
    async sendAccountConfirmation({ confirmationUrl }) {
      urls.push(confirmationUrl);
      return { sent: true };
    },
    async sendWelcome() { return { sent: true }; },
  });

  const registerRes = mockResponse();
  await accountRegisterHandler(request({
    name: 'Cliente', email: 'reenvio@exemplo.com', password: 'senha-segura',
  }, '10.0.0.2'), registerRes, ctx);
  assert.equal(urls.length, 1);

  for (const email of ['reenvio@exemplo.com', 'ninguem@exemplo.com']) {
    const res = mockResponse();
    await accountResendConfirmationHandler(request({ email }, '10.0.0.2'), res, ctx);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true });
  }
  assert.equal(urls.length, 1, 'reenvio imediato deve aguardar o intervalo mínimo');

  const account = await store.getJson(accountPath('reenvio@exemplo.com'));
  account.emailVerification.lastSentAt = new Date(Date.now() - 61_000).toISOString();
  await store.putJson(accountPath(account.email), account);

  const resendRes = mockResponse();
  await accountResendConfirmationHandler(
    request({ email: 'reenvio@exemplo.com' }, '10.0.0.2'), resendRes, ctx,
  );
  assert.equal(resendRes.statusCode, 200);
  assert.equal(urls.length, 2);

  const oldToken = new URL(urls[0]).searchParams.get('confirm');
  const newToken = new URL(urls[1]).searchParams.get('confirm');
  await assert.rejects(confirmEmailVerification({ store, token: oldToken }), /confirmation_invalid/);
  assert.equal((await confirmEmailVerification({ store, token: newToken })).status, 'confirmed');

  const verifiedRes = mockResponse();
  await accountResendConfirmationHandler(
    request({ email: 'reenvio@exemplo.com' }, '10.0.0.2'), verifiedRes, ctx,
  );
  assert.deepEqual(JSON.parse(verifiedRes.body), { ok: true });
  assert.equal(urls.length, 2);
});

test('falha do Brevo não quebra cadastro e permite reenviar depois', async () => {
  const store = new MemoryStore();
  let attempts = 0;
  const ctx = context(store, {
    enabled: true,
    async sendAccountConfirmation() {
      attempts += 1;
      return attempts === 1
        ? { sent: false, reason: 'email_provider_error', status: 503 }
        : { sent: true };
    },
    async sendWelcome() { return { sent: true }; },
  });
  const registerRes = mockResponse();
  await accountRegisterHandler(request({
    name: 'Cliente', email: 'falha@exemplo.com', password: 'senha-segura',
  }, '10.0.0.3'), registerRes, ctx);
  assert.equal(registerRes.statusCode, 201);
  assert.ok(await store.getJson(accountPath('falha@exemplo.com')));

  const account = await store.getJson(accountPath('falha@exemplo.com'));
  account.emailVerification.lastSentAt = new Date(Date.now() - 61_000).toISOString();
  await store.putJson(accountPath(account.email), account);
  const resendRes = mockResponse();
  await accountResendConfirmationHandler(
    request({ email: 'falha@exemplo.com' }, '10.0.0.3'), resendRes, ctx,
  );
  assert.equal(resendRes.statusCode, 200);
  assert.equal(attempts, 2);
});

test('e-mails de confirmação e boas-vindas têm estética da loja e escapam dados', async () => {
  const requests = [];
  const adapter = createEmailAdapter({
    BREVO_API_KEY: 'chave-de-teste',
    EMAIL_FROM: 'loja@exemplo.com',
    EMAIL_FROM_NAME: 'Pretty Poison',
    PUBLIC_BASE_URL: 'https://loja.exemplo/',
  }, async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return { ok: true, status: 201 };
  });
  const account = { name: 'Cliente <b>Teste</b>', email: 'Cliente@Exemplo.com' };

  await adapter.sendAccountConfirmation({
    account,
    confirmationUrl: 'https://loja.exemplo/colecao.html?confirm=abc&x=1',
  });
  await adapter.sendWelcome({
    account,
    collectionUrl: 'https://loja.exemplo/colecao.html',
  });

  assert.equal(requests.length, 2);
  assert.match(requests[0].body.subject, /Confirme seu e-mail/);
  assert.match(requests[0].body.htmlContent, /CONFIRMAR MEU E-MAIL|Confirmar meu e-mail/);
  assert.match(requests[0].body.htmlContent, /Recebemos seu cadastro e estamos quase lá!/);
  assert.match(requests[0].body.htmlContent, /confirm=abc&amp;x=1/);
  assert.match(requests[1].body.subject, /Bem-vinda/);
  assert.match(requests[1].body.htmlContent, /ABRIR MINHA COLEÇÃO|Abrir minha coleção/);
  assert.match(requests[1].body.htmlContent, /Seu e-mail foi confirmado\. Bem-vinda à Pretty Poison!/);
  for (const { body } of requests) {
    assert.match(body.htmlContent, /<meta name="color-scheme" content="light only">/);
    assert.match(body.htmlContent, /<meta name="supported-color-schemes" content="light only">/);
    assert.match(body.htmlContent, /:root \{ color-scheme: light only;/);
    assert.match(body.htmlContent, /bgcolor="#fff1f6"/);
    assert.match(body.htmlContent, /linear-gradient\(#fff1f6,#fff1f6\)/);
    assert.match(body.htmlContent, /<img src="https:\/\/loja\.exemplo\/api\/logo\.png" width="84" height="80" alt="Pretty Poison"/);
    assert.match(body.htmlContent, /PRETTY POISON/);
    assert.match(body.htmlContent, /By Elfka/);
    assert.match(body.htmlContent, /ÁUDIOS SUBLIMINARES/);
    assert.match(body.textContent, /PRETTY POISON/);
    assert.match(body.textContent, /ÁUDIOS SUBLIMINARES/);
    assert.match(body.htmlContent, /Cliente &lt;b&gt;Teste&lt;\/b&gt;/);
    assert.doesNotMatch(body.htmlContent, /<b>Teste<\/b>/);
    assert.doesNotMatch(`${body.subject} ${body.htmlContent} ${body.textContent}`, /checkout/i);
    assert.doesNotMatch(`${body.subject} ${body.htmlContent} ${body.textContent}`, /sua Minha coleção/i);
  }
});
