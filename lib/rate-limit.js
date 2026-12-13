// Limite simples em memória por instância. Não substitui WAF/rate limit da
// plataforma, mas reduz abuso óbvio em login/checkout no plano gratuito.
const buckets = new Map();

export function rateLimit(key, { limit, windowMs, now = Date.now() }) {
  const bucket = buckets.get(key) || [];
  const recent = bucket.filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  return true;
}

export function clientKey(req, scope) {
  const forwarded = req.headers?.['x-forwarded-for'] || '';
  const ip = String(forwarded).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  return `${scope}:${ip}`;
}
