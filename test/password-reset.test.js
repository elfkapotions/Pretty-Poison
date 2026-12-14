import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAccountFromSession, issuePasswordReset, loginAccount, registerAccount, resetPassword,
} from '../lib/domain.js';
import { MemoryStore } from '../lib/store.js';
import { createEmailAdapter } from '../lib/email.js';

const config = { tokenSecret: 'x'.repeat(40) };

async function setup() {
  const store = new MemoryStore();
  const { account, sessionToken } = await registerAccount({
    store, config, name: 'Cliente', email: 'c@exemplo.com', password: 'senha-antiga', language: 'en',
  });
  return { store, account, sessionToken };
}

test('esqueceu a senha: link troca, uso único e derruba sessão antiga', async () => {
  const { store, sessionToken } = await setup();
  const issued = await issuePasswordReset({ store, email: 'c@exemplo.com', language: 'es' });
  assert.ok(issued.resetToken);
  assert.equal(issued.account.language, 'es');
  // Pedir de novo na hora não gera outro link (throttle).
  assert.equal(await issuePasswordReset({ store, email: 'c@exemplo.com' }), null);
  // E-mail sem conta não revela nada.
  assert.equal(await issuePasswordReset({ store, email: 'ninguem@exemplo.com' }), null);

  const { account, sessionToken: newSession } = await resetPassword({
    store, config, token: issued.resetToken, password: 'senha-nova-123',
  });
  assert.ok(account.emailVerifiedAt, 'link no e-mail confirma a posse');
  assert.equal(await getAccountFromSession({ store, config, sessionToken }), null);
  assert.ok(await getAccountFromSession({ store, config, sessionToken: newSession }));
  await assert.rejects(
    resetPassword({ store, config, token: issued.resetToken, password: 'outra-senha-123' }),
    /reset_invalid/,
  );
  await assert.rejects(
    loginAccount({ store, config, email: 'c@exemplo.com', password: 'senha-antiga' }),
    /invalid_credentials/,
  );
  const login = await loginAccount({ store, config, email: 'c@exemplo.com', password: 'senha-nova-123' });
  assert.ok(login.sessionToken);
});

test('link vencido não troca a senha', async () => {
  const { store } = await setup();
  const now = Date.now();
  const issued = await issuePasswordReset({ store, email: 'c@exemplo.com', now });
  await assert.rejects(
    resetPassword({ store, config, token: issued.resetToken, password: 'senha-nova-123', now: now + 61 * 60_000 }),
    /reset_expired/,
  );
});

test('e-mail de trocar a senha nos 3 idiomas, mesma estética e trava de cores', async () => {
  const sent = [];
  const email = createEmailAdapter({
    BREVO_API_KEY: 'chave-teste', EMAIL_FROM: 'loja@exemplo.com',
    EMAIL_FROM_NAME: 'Pretty Poison', PUBLIC_BASE_URL: 'https://prettypoison.vercel.app',
  }, async (url, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, status: 201 };
  });
  for (const language of ['pt', 'en', 'es']) {
    await email.sendPasswordReset({
      account: { name: 'Cliente', email: 'c@exemplo.com', language },
      resetUrl: 'https://prettypoison.vercel.app/colecao.html?reset=token-teste',
    });
  }
  assert.equal(sent.length, 3);
  assert.match(sent[0].subject, /Trocar sua senha/);
  assert.match(sent[1].subject, /Reset your password/);
  assert.match(sent[2].subject, /Cambiar tu contraseña/);
  for (const message of sent) {
    assert.match(message.htmlContent, /color-scheme: light only/);
    assert.match(message.htmlContent, /colecao\.html\?reset=token-teste/);
    assert.match(message.textContent, /colecao\.html\?reset=token-teste/);
  }
});
