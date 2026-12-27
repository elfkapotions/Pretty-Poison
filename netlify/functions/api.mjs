// Entrada da loja na Netlify (Functions em Node + Netlify Blobs).
// Reaproveita os mesmos handlers da Vercel: só traduz Request/Response.
// Todas as rotas /api/* caem aqui, igual ao Worker da branch Cloudflare.
import {
  accountHandler, adminLoginHandler, adminProductsHandler, checkoutHandler,
  createContext, downloadHandler, downloadsHandler, mercadoPagoWebhookHandler,
  orderHandler, productsHandler, stripeWebhookHandler,
} from '../../lib/handlers.js';
import { adminUploadHandler } from '../../lib/admin-upload.js';
import { NetlifyBlobsStore } from '../../lib/store.js';
import { migrateFromVercel } from '../migrate.js';
import logoHandler from '../../api/logo.png.js';

let cachedContext;
let cachedStore;
function contextFor() {
  if (!cachedStore) cachedStore = new NetlifyBlobsStore();
  if (!cachedContext) {
    // APP_ENV=production liga as mesmas travas da Vercel em produção
    // (sem produto de teste, sem Pix de teste, Stripe só com chave live,
    // segredos fracos recusados) mesmo fora da Vercel.
    const env = { ...process.env, APP_ENV: 'production', STORE_DRIVER: 'netlify-blobs' };
    cachedContext = createContext(env, cachedStore);
  }
  return cachedContext;
}

class ResponseShim {
  constructor() {
    this.statusCode = 200;
    this.headers = new Headers();
    this.body = null;
    this.headersSent = false;
    this.writableEnded = false;
    this.destroyed = false;
    this._listeners = {};
    this._chunks = [];
  }
  setHeader(name, value) {
    if (String(name).toLowerCase() === 'set-cookie') this.headers.append(name, String(value));
    else this.headers.set(name, String(value));
  }
  getHeader(name) { return this.headers.get(name); }
  removeHeader(name) { this.headers.delete(name); }
  once(event, fn) { (this._listeners[event] ||= []).push(fn); return this; }
  on(event, fn) { return this.once(event, fn); }
  emit(event, arg) { for (const fn of this._listeners[event] || []) fn(arg); }
  write(chunk) {
    this.headersSent = true;
    this._chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return true;
  }
  end(chunk) {
    if (chunk !== undefined && chunk !== null && chunk !== '') this.write(chunk);
    this.headersSent = true;
    this.writableEnded = true;
    if (this.body === null) {
      this.body = this._chunks.length ? Buffer.concat(this._chunks) : null;
    }
    this.emit('finish');
    this.emit('close');
  }
  destroy(error) {
    this.destroyed = true;
    if (error) this._error = error;
    this.emit('close');
  }
  sendStream(stream) {
    // Download/capa em streaming: a Netlify entrega até 20 MB por resposta
    // assim; o armazenamento já fatia o arquivo nesse teto (Range/206).
    this.headersSent = true;
    this.body = stream;
    this.writableEnded = true;
    this.emit('finish');
  }
}

function requestShim(request, url, netlifyContext) {
  const headers = {};
  for (const [name, value] of request.headers) headers[name.toLowerCase()] = value;
  headers.host = url.host;
  if (!headers['x-forwarded-proto']) headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  const ip = netlifyContext?.ip
    || headers['x-nf-client-connection-ip']
    || String(headers['x-forwarded-for'] || '').split(',')[0].trim()
    || 'unknown';
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: ip },
    query: Object.fromEntries(url.searchParams),
    rawBodyStream: request.body,
    once() { return this; },
    on() { return this; },
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      const reader = request.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield Buffer.from(value);
      }
    },
  };
}

async function runHandler(handler, request, url, ctx, netlifyContext, extra) {
  const req = requestShim(request, url, netlifyContext);
  const res = new ResponseShim();
  await handler(req, res, ctx, extra);
  const body = [204, 304].includes(res.statusCode) || req.method === 'HEAD'
    ? null
    : res.body;
  return new Response(body, { status: res.statusCode, headers: res.headers });
}

const ROUTES = [
  [/^\/api\/products$/, (req, res, ctx) => productsHandler(req, res, ctx)],
  [/^\/api\/checkout$/, (req, res, ctx) => checkoutHandler(req, res, ctx)],
  [/^\/api\/download$/, (req, res, ctx) => downloadHandler(req, res, ctx)],
  [/^\/api\/account$/, (req, res, ctx) => accountHandler(req, res, ctx)],
  [/^\/api\/admin\/login$/, (req, res, ctx) => adminLoginHandler(req, res, ctx)],
  [/^\/api\/admin\/products$/, (req, res, ctx) => adminProductsHandler(req, res, ctx)],
  [/^\/api\/admin\/upload$/, (req, res, ctx) => adminUploadHandler(req, res, ctx)],
  [/^\/api\/webhooks\/mercado-pago$/, (req, res, ctx) => mercadoPagoWebhookHandler(req, res, ctx)],
  [/^\/api\/webhooks\/stripe$/, (req, res, ctx) => stripeWebhookHandler(req, res, ctx)],
];

export default async (request, netlifyContext) => {
  const url = new URL(request.url);
  const ctx = contextFor();
  if (url.pathname === '/api/admin/migrate-from-vercel') {
    return migrateFromVercel(request, ctx.env, cachedStore);
  }
  const orderMatch = /^\/api\/orders\/([^/]+)(\/downloads)?$/.exec(url.pathname);
  if (orderMatch) {
    const handler = orderMatch[2] ? downloadsHandler : orderHandler;
    return runHandler(
      handler, request, url, ctx, netlifyContext, decodeURIComponent(orderMatch[1]),
    );
  }
  if (url.pathname === '/api/logo.png') {
    return runHandler((req, res) => logoHandler(req, res), request, url, ctx, netlifyContext);
  }
  for (const [pattern, handler] of ROUTES) {
    if (pattern.test(url.pathname)) {
      return runHandler(handler, request, url, ctx, netlifyContext);
    }
  }
  return Response.json({ error: 'not_found' }, { status: 404 });
};

export const config = {
  path: '/api/*',
};
