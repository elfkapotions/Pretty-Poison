import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

export const newId = (prefix) => `${prefix}_${randomBytes(18).toString('base64url')}`;
export const randomToken = () => randomBytes(32).toString('base64url');
export const sha256Hex = async (value) => {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(String(value)).digest('hex');
};

function b64urlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function signToken(payload, secret) {
  if (!secret) throw new Error('missing_token_secret');
  const body = b64urlJson(payload);
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token, secret, now = Date.now()) {
  if (!secret || typeof token !== 'string') return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    if (!Number.isFinite(payload.exp) || payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

// Senhas de clientes: scrypt com salt aleatório por conta. O formato guarda
// os parâmetros para permitir fortalecê-los no futuro sem invalidar contas.
const PASSWORD_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(String(password), salt, PASSWORD_PARAMS.keylen, {
    N: PASSWORD_PARAMS.N, r: PASSWORD_PARAMS.r, p: PASSWORD_PARAMS.p,
  });
  return [
    'scrypt', PASSWORD_PARAMS.N, PASSWORD_PARAMS.r, PASSWORD_PARAMS.p,
    salt.toString('base64url'), Buffer.from(derived).toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password, stored) {
  try {
    const [kind, n, r, p, saltText, hashText, extra] = String(stored || '').split('$');
    if (kind !== 'scrypt' || extra) return false;
    const N = Number(n); const blockSize = Number(r); const parallel = Number(p);
    if (!Number.isInteger(N) || N < 8192 || N > 131072 || (N & (N - 1)) !== 0) return false;
    if (!Number.isInteger(blockSize) || blockSize < 1 || blockSize > 32) return false;
    if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8) return false;
    const salt = Buffer.from(saltText || '', 'base64url');
    const expected = Buffer.from(hashText || '', 'base64url');
    if (salt.length < 16 || expected.length < 32 || expected.length > 128) return false;
    const derived = Buffer.from(await scryptAsync(String(password), salt, expected.length, {
      N, r: blockSize, p: parallel,
    }));
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function safeEqual(a, b) {
  const aa = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return aa.length === bb.length && aa.length > 0 && timingSafeEqual(aa, bb);
}
