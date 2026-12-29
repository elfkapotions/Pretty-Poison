import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ADMIN_SESSION_TTL_MS, adminClearCookieHeader, adminCookieHeader,
  adminLogin, issueAdminSession, requireAdmin,
} from '../lib/admin.js';
import { adminLoginHandler } from '../lib/handlers.js';

const env = {
  TOKEN_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres!!',
  ADMIN_PASSWORD: 'senha-admin-teste-123',
};
const now = Date.UTC(2026, 11, 28, 23, 0, 0);

function mockRes() {
  return {
    headers: {}, statusCode: 0, body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b || ''; },
  };
}
const ctx = { env, store: { getJson: async () => null }, email: { enabled: false } };

test('sessão do Admin dura 5 dias (token e cookie)', async () => {
  assert.equal(ADMIN_SESSION_TTL_MS, 5 * 24 * 3600_000);
  const token = adminLogin({ password: env.ADMIN_PASSWORD, env, now });
  const req = { headers: { cookie: `pp_admin=${encodeURIComponent(token)}` } };
  // 4 dias depois ainda entra; 6 dias depois, não (pede senha).
  await requireAdmin(req, env, now + 4 * 24 * 3600_000, ctx.store);
  await assert.rejects(() => requireAdmin(req, env, now + 6 * 24 * 3600_000, ctx.store));
  const cookie = adminCookieHeader(token, { now });
  assert.match(cookie, /Max-Age=432000/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
});

test('abrir o Admin com sessão válida entra direto e renova; sem sessão pede senha', async () => {
  const token = issueAdminSession({ env, now, version: 0 });
  const req = {
    method: 'POST', url: '/api/admin/login?action=session',
    headers: { cookie: `pp_admin=${encodeURIComponent(token)}`, host: 'prettypoison.vercel.app' },
  };
  const res = mockRes();
  await adminLoginHandler(req, res, ctx);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['set-cookie'], /Max-Age=432000/);

  const res2 = mockRes();
  await adminLoginHandler({ ...req, headers: { host: 'prettypoison.vercel.app' } }, res2, ctx);
  assert.equal(res2.statusCode, 401);
});

test('Sair encerra a sessão (apaga o cookie)', async () => {
  assert.match(adminClearCookieHeader(), /Max-Age=0/);
  const res = mockRes();
  await adminLoginHandler({
    method: 'POST', url: '/api/admin/login?action=logout',
    headers: { host: 'prettypoison.vercel.app' },
  }, res, ctx);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['set-cookie'], /pp_admin=;/);
  assert.match(res.headers['set-cookie'], /Max-Age=0/);
});

test('Admin confere a sessão ao abrir e menu do celular rola até o fim', () => {
  const html = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.ok(html.includes("api('/api/admin/login?action=session'"));
  assert.ok(html.includes("api('/api/admin/login?action=logout'"));
  assert.ok(html.includes('id="lock" class="checking"'));
  // Menu celular: rolagem própria, altura da tela, respiro para a barra inferior.
  assert.match(html, /\.side\{height:100dvh;overflow-y:auto/);
  assert.match(html, /padding-bottom:calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
  // Ícone da notinha em SVG, igual aos outros (sem emoji).
  assert.ok(!html.includes('<span class="ico">🧾</span>'));
});
