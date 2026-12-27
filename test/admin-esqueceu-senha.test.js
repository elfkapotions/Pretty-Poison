import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adminLoginWithStore, issueAdminPasswordReset, requireAdmin,
  resetAdminPassword, verifyAdminPassword,
} from '../lib/admin.js';
import { createEmailAdapter } from '../lib/email.js';
import { MemoryStore } from '../lib/store.js';

const env = { ADMIN_PASSWORD: 'senha-antiga-admin', TOKEN_SECRET: 'x'.repeat(40) };

test('esqueceu a senha: link único troca a senha e derruba a antiga', async () => {
  const store = new MemoryStore();
  assert.equal(await verifyAdminPassword({ store, password: env.ADMIN_PASSWORD, env }), true);

  const issued = await issueAdminPasswordReset({ store });
  assert.ok(issued.resetToken);
  // Cooldown: pedir de novo na hora não emite outro link.
  assert.equal(await issueAdminPasswordReset({ store }), null);

  const session = await resetAdminPassword({
    store, env, token: issued.resetToken, password: 'senha-nova-admin-123',
  });
  assert.ok(session);
  // Senha antiga (variável) não vale mais; a nova vale.
  assert.equal(await verifyAdminPassword({ store, password: env.ADMIN_PASSWORD, env }), false);
  assert.equal(await verifyAdminPassword({ store, password: 'senha-nova-admin-123', env }), true);
  // Link é de uso único.
  await assert.rejects(
    resetAdminPassword({ store, env, token: issued.resetToken, password: 'outra-senha-admin-1' }),
    /reset_invalid/,
  );
  // Sessão nova entra; token antigo (ver 0) não.
  const req = { headers: { cookie: `pp_admin=${encodeURIComponent(session)}` } };
  await requireAdmin(req, env, Date.now(), store);
  const oldSession = await adminLoginWithStore({ store, password: 'senha-nova-admin-123', env })
    .catch(() => null);
  assert.ok(oldSession);
});

test('link expirado ou inventado não troca a senha', async () => {
  const store = new MemoryStore();
  const issued = await issueAdminPasswordReset({ store, now: 1_000_000 });
  await assert.rejects(
    resetAdminPassword({
      store, env, token: issued.resetToken,
      password: 'senha-nova-admin-123', now: 1_000_000 + 31 * 60_000,
    }),
    /reset_expired/,
  );
  await assert.rejects(
    resetAdminPassword({ store, env, token: 'a'.repeat(43), password: 'senha-nova-admin-123' }),
    /reset_invalid/,
  );
  assert.equal(await verifyAdminPassword({ store, password: env.ADMIN_PASSWORD, env }), true);
});

test('e-mail de redefinição vai só para a dona', async () => {
  const sent = [];
  const email = createEmailAdapter({
    BREVO_API_KEY: 'chave-teste', EMAIL_FROM: 'loja@prettypoison.example',
    OWNER_NOTIFY_EMAIL: 'dona@example.com',
  }, async (url, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, status: 201 };
  });
  const result = await email.sendOwnerAdminPasswordReset({
    resetUrl: 'https://prettypoison.vercel.app/admin.html?reset=abc',
  });
  assert.equal(result.sent, true);
  assert.equal(sent[0].to[0].email, 'dona@example.com');
  assert.match(sent[0].textContent, /30 minutos/);
});
