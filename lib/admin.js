import { createHash } from 'node:crypto';
import {
  hashPassword, randomToken, safeEqual, signToken, verifyPassword, verifyToken,
} from './crypto.js';
import { DomainError } from './domain.js';

export const ADMIN_COOKIE = 'pp_admin';
export const ADMIN_AUTH_PATH = 'system/admin-auth.json';
export const ADMIN_RESET_TTL_MS = 30 * 60_000;
export const ADMIN_RESET_RESEND_MS = 2 * 60_000;
export const ADMIN_RESET_MAX_PER_DAY = 5;
// Sessão longa (30 dias, renovada ao abrir o Admin): ela não precisa
// digitar a senha a cada recarregada. Sair encerra na hora.
export const ADMIN_SESSION_TTL_MS = 30 * 24 * 3600_000;

const hashResetToken = (token) => createHash('sha256').update(String(token)).digest('hex');

export async function getAdminAuth(store) {
  if (!store?.getJson) return null;
  const auth = await store.getJson(ADMIN_AUTH_PATH).catch(() => null);
  return auth && typeof auth === 'object' ? auth : null;
}

function assertAdminConfig(env) {
  const secret = env.TOKEN_SECRET || '';
  if (!secret) throw new DomainError('admin_not_configured', 503);
  if (secret.length < 32) throw new DomainError('admin_weak_config', 503);
  return secret;
}

// A senha guardada (hash no Blob privado) prevalece. A variável
// ADMIN_PASSWORD só vale enquanto ela nunca trocou a senha pelo link.
export async function verifyAdminPassword({ store, password, env = process.env }) {
  const auth = await getAdminAuth(store);
  if (auth?.passwordHash) return verifyPassword(password, auth.passwordHash);
  const expected = env.ADMIN_PASSWORD || '';
  if (!expected || expected.length < 12) throw new DomainError('admin_not_configured', 503);
  return safeEqual(password, expected);
}

export function adminLogin({ password, env = process.env, now = Date.now(), version = 0 }) {
  const expected = env.ADMIN_PASSWORD || '';
  const secret = assertAdminConfig(env);
  if (!expected) throw new DomainError('admin_not_configured', 503);
  if (expected.length < 12) throw new DomainError('admin_weak_config', 503);
  if (!safeEqual(password, expected)) throw new DomainError('invalid_admin_password', 401);
  const exp = now + ADMIN_SESSION_TTL_MS;
  return signToken({ typ: 'admin', exp, ver: version }, secret);
}

export async function adminLoginWithStore({ store, password, env = process.env, now = Date.now() }) {
  const secret = assertAdminConfig(env);
  const auth = await getAdminAuth(store);
  const ok = auth?.passwordHash
    ? await verifyPassword(password, auth.passwordHash)
    : await verifyAdminPassword({ store, password, env });
  if (!ok) throw new DomainError('invalid_admin_password', 401);
  const exp = now + ADMIN_SESSION_TTL_MS;
  return signToken({ typ: 'admin', exp, ver: auth?.passwordVersion || 0 }, secret);
}

// Emite o link de redefinição. Retorna null quando deve aguardar (cooldown
// ou limite do dia) para quem chama responder sempre igual, sem revelar nada.
export async function issueAdminPasswordReset({ store, now = Date.now() }) {
  if (!store?.getJson || !store?.putJson) throw new DomainError('admin_not_configured', 503);
  const auth = (await getAdminAuth(store)) || {};
  const reset = auth.reset || {};
  const lastSentAt = Date.parse(reset.lastSentAt || '');
  if (Number.isFinite(lastSentAt) && now - lastSentAt < ADMIN_RESET_RESEND_MS) return null;
  const day = new Date(now).toISOString().slice(0, 10);
  const sentToday = reset.sentDay === day ? (reset.sentCount || 0) : 0;
  if (sentToday >= ADMIN_RESET_MAX_PER_DAY) return null;
  const token = randomToken();
  const next = {
    ...auth,
    reset: {
      tokenHash: hashResetToken(token),
      expiresAt: new Date(now + ADMIN_RESET_TTL_MS).toISOString(),
      lastSentAt: new Date(now).toISOString(),
      sentDay: day,
      sentCount: sentToday + 1,
      usedAt: null,
    },
    updatedAt: new Date(now).toISOString(),
  };
  await store.putJson(ADMIN_AUTH_PATH, next);
  return { resetToken: token };
}

// Troca a senha somente com o token do e-mail: uso único, expira em 30 min,
// guardado só com hash. Derruba sessões antigas (passwordVersion sobe).
export async function resetAdminPassword({ store, env = process.env, token, password, now = Date.now() }) {
  const secret = assertAdminConfig(env);
  const cleanToken = String(token || '').trim();
  const cleanPassword = String(password || '');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(cleanToken)) {
    throw new DomainError('reset_invalid', 400);
  }
  if (cleanPassword.length < 12 || cleanPassword.length > 128) {
    throw new DomainError('admin_password_weak', 400);
  }
  const auth = await getAdminAuth(store);
  const reset = auth?.reset;
  if (!reset?.tokenHash || reset.usedAt
      || !safeEqual(reset.tokenHash, hashResetToken(cleanToken))) {
    throw new DomainError('reset_invalid', 400);
  }
  const expiresAt = Date.parse(reset.expiresAt || '');
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    throw new DomainError('reset_expired', 400);
  }
  const version = (auth.passwordVersion || 0) + 1;
  const next = {
    ...auth,
    passwordHash: await hashPassword(cleanPassword),
    passwordVersion: version,
    passwordChangedAt: new Date(now).toISOString(),
    reset: { ...reset, usedAt: new Date(now).toISOString() },
    updatedAt: new Date(now).toISOString(),
  };
  await store.putJson(ADMIN_AUTH_PATH, next);
  const exp = now + ADMIN_SESSION_TTL_MS;
  return signToken({ typ: 'admin', exp, ver: version }, secret);
}

export async function requireAdmin(req, env = process.env, now = Date.now(), store = null) {
  const cookie = req.headers?.cookie || req.headers?.Cookie || '';
  const match = cookie.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${ADMIN_COOKIE}=`));
  let token = '';
  try { token = match ? decodeURIComponent(match.slice(ADMIN_COOKIE.length + 1)) : ''; } catch { token = ''; }
  const payload = verifyToken(token, env.TOKEN_SECRET || '', now);
  if (!payload || payload.typ !== 'admin') throw new DomainError('admin_unauthorized', 401);
  if (store) {
    const auth = await getAdminAuth(store);
    if ((payload.ver || 0) !== (auth?.passwordVersion || 0)) {
      throw new DomainError('admin_unauthorized', 401);
    }
  }
  return payload;
}

export function issueAdminSession({ env = process.env, now = Date.now(), version = 0 } = {}) {
  const secret = assertAdminConfig(env);
  return signToken({ typ: 'admin', exp: now + ADMIN_SESSION_TTL_MS, ver: version }, secret);
}

export function adminCookieHeader(token, { secure = true, now = Date.now() } = {}) {
  const expires = new Date(now + ADMIN_SESSION_TTL_MS).toUTCString();
  return `${ADMIN_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ADMIN_SESSION_TTL_MS / 1000}; Expires=${expires}${secure ? '; Secure' : ''}`;
}

export function adminClearCookieHeader({ secure = true } = {}) {
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;
}
