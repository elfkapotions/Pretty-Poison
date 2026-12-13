import { safeEqual, signToken, verifyToken } from './crypto.js';
import { DomainError } from './domain.js';

export const ADMIN_COOKIE = 'pp_admin';

export function adminLogin({ password, env = process.env, now = Date.now() }) {
  const expected = env.ADMIN_PASSWORD || '';
  const secret = env.TOKEN_SECRET || '';
  if (!expected || !secret) throw new DomainError('admin_not_configured', 503);
  if (expected.length < 12 || secret.length < 32) throw new DomainError('admin_weak_config', 503);
  if (!safeEqual(password, expected)) throw new DomainError('invalid_admin_password', 401);
  const exp = now + 12 * 3600_000;
  return signToken({ typ: 'admin', exp }, secret);
}

export function requireAdmin(req, env = process.env, now = Date.now()) {
  const cookie = req.headers?.cookie || req.headers?.Cookie || '';
  const match = cookie.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${ADMIN_COOKIE}=`));
  let token = '';
  try { token = match ? decodeURIComponent(match.slice(ADMIN_COOKIE.length + 1)) : ''; } catch { token = ''; }
  const payload = verifyToken(token, env.TOKEN_SECRET || '', now);
  if (!payload || payload.typ !== 'admin') throw new DomainError('admin_unauthorized', 401);
  return payload;
}

export function adminCookieHeader(token, { secure = true } = {}) {
  return `${ADMIN_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 3600}${secure ? '; Secure' : ''}`;
}
