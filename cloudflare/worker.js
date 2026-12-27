// Entrada da loja na Cloudflare (Workers + arquivos estáticos + R2).
// Reaproveita os mesmos handlers da Vercel: só traduz Request/Response.
import { Readable } from 'node:stream';
import {
  accountHandler, adminLoginHandler, adminProductsHandler, checkoutHandler,
  createContext, downloadHandler, downloadsHandler, mercadoPagoWebhookHandler,
  orderHandler, productsHandler, stripeWebhookHandler,
} from '../lib/handlers.js';
import { adminUploadHandler } from '../lib/admin-upload.js';
import { migrateFromVercel } from './migrate.js';

let cachedContext;
function contextFor(env) {
  if (!cachedContext) cachedContext = createContext(env, env.STORE);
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
  setHeader(name, value) { this.headers.set(name, String(value)); }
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
    this.headersSent = true;
    this.body = stream;
    this.writableEnded = true;
    this.emit('finish');
  }
}

function requestShim(request, url) {
  const headers = {};
  for (const [name, value] of request.headers) headers[name.toLowerCase()] = value;
  headers.host = url.host;
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: request.headers.get('cf-connecting-ip') || 'unknown' },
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
  return req;
}

async function runHandler(handler, request, url, ctx, extra) {
  const req = requestShim(request, url);
  const res = new ResponseShim();
  // pipeDownload faz nodeStream.pipe(res) para streams Node; para stream web
  // (R2) ele também passa por Readable.fromWeb antes. O shim recebe write/end.
  await handler(req, res, ctx, extra);
  const body = [204, 304].includes(res.statusCode) ? null : res.body;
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/admin/migrate-from-vercel') {
      return migrateFromVercel(request, env);
    }
    if (url.pathname.startsWith('/api/')) {
      const ctx = contextFor(env);
      const orderMatch = /^\/api\/orders\/([^/]+)(\/downloads)?$/.exec(url.pathname);
      if (orderMatch) {
        const handler = orderMatch[2] ? downloadsHandler : orderHandler;
        return runHandler(handler, request, url, ctx, decodeURIComponent(orderMatch[1]));
      }
      if (url.pathname === '/api/logo.png') {
        return env.ASSETS.fetch(new Request(new URL('/logo.png', url), request));
      }
      for (const [pattern, handler] of ROUTES) {
        if (pattern.test(url.pathname)) return runHandler(handler, request, url, ctx);
      }
      return Response.json({ error: 'not_found' }, { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
