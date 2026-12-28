import { DomainError } from './domain.js';

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function readJson(req, maxBytes = 64 * 1024) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > maxBytes) throw new DomainError('body_too_large', 413);
    if (!req.body) return {};
    try {
      const parsed = JSON.parse(req.body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not_object');
      return parsed;
    } catch { throw new DomainError('invalid_json'); }
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > maxBytes) throw new DomainError('body_too_large', 413);
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not_object');
    return parsed;
  } catch { throw new DomainError('invalid_json'); }
}

export async function readRawBody(req, maxBytes = 256 * 1024) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) throw new DomainError('body_too_large', 413);
    return req.body;
  }
  if (typeof req.body === 'string') {
    const raw = Buffer.from(req.body);
    if (raw.length > maxBytes) throw new DomainError('body_too_large', 413);
    return raw;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > maxBytes) throw new DomainError('body_too_large', 413);
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function handleError(res, error) {
  if (error instanceof DomainError) {
    return sendJson(res, error.status, { error: error.code, ...(error.details || {}) });
  }
  console.error('internal_error', error?.code || error?.name || 'unknown');
  // Código do erro (sem dado sensível) para a dona mostrar na tela e
  // a gente diagnosticar sem depender de log que ela não vê.
  return sendJson(res, 500, {
    error: error?.code || 'internal_error',
    ...(error?.causeName ? { cause: error.causeName } : {}),
  });
}

export function methodGuard(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  sendJson(res, 405, { error: 'method_not_allowed' });
  return false;
}
