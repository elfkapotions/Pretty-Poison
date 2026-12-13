import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const newId = (prefix) => `${prefix}_${randomBytes(18).toString('base64url')}`;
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

export function safeEqual(a, b) {
  const aa = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return aa.length === bb.length && aa.length > 0 && timingSafeEqual(aa, bb);
}
