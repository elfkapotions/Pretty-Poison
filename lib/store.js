import { isTestSiteEnv } from './domain.js';

// Adaptador de persistência.
// Interface usada pelo domínio:
//   getJson(path) -> objeto | null
//   putJson(path, objeto) -> void
//   headFile(pathname) -> { pathname, sizeBytes, contentType } | null
//   deleteFiles(pathnames) -> void (apaga de vez do Blob; lança se falhar)
//   openDownload(pathname, { range, ifRange, expiresAtMs }) -> resposta em stream
// Em produção, catálogo/pedidos/grants ficam como JSON no Blob PRIVADO e os
// arquivos pagos também. Em testes/dev local, MemoryStore substitui tudo.

const EXTENSION_CONTENT_TYPES = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
};

export function contentTypeForPathname(pathname) {
  const extension = String(pathname || '').split('.').pop()?.toLowerCase();
  return EXTENSION_CONTENT_TYPES[extension] || 'application/octet-stream';
}

function parseSingleRange(range, sizeBytes) {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
  if (!match || (!match[1] && !match[2])) return { invalid: true };
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, sizeBytes - suffix);
    end = sizeBytes - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : sizeBytes - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
      return { invalid: true };
    }
    end = Math.min(end, sizeBytes - 1);
  }
  if (sizeBytes === 0 || start >= sizeBytes) return { unsatisfiable: true };
  return { start, end };
}

export class MemoryStore {
  constructor(seed = {}) {
    const { __files = {}, ...jsonSeed } = seed;
    this.map = new Map(Object.entries(structuredClone(jsonSeed)));
    this.files = new Map(Object.entries(__files).map(([pathname, file]) => [
      pathname,
      {
        bytes: Buffer.isBuffer(file?.bytes) ? Buffer.from(file.bytes) : Buffer.from(file?.bytes || []),
        contentType: file?.contentType || contentTypeForPathname(pathname),
      },
    ]));
  }
  async getJson(path) {
    const value = this.map.get(path);
    return value === undefined ? null : structuredClone(value);
  }
  async putJson(path, value, { allowOverwrite = true } = {}) {
    if (!allowOverwrite && this.map.has(path)) throw new Error('blob_already_exists');
    this.map.set(path, structuredClone(value));
  }
  async listJsonPaths(prefix) {
    return [...this.map.keys()].filter((path) => path.startsWith(prefix)).sort();
  }
  async signedDownloadUrl(pathname, expiresAtMs) {
    return `https://downloads.invalid/${encodeURIComponent(pathname)}?exp=${expiresAtMs}`;
  }
  async headFile(pathname) {
    const file = this.files.get(pathname);
    if (!file) return null;
    return { pathname, sizeBytes: file.bytes.length, contentType: file.contentType };
  }
  async listAllFiles() {
    const json = [...this.map.keys()].map((pathname) => ({
      pathname, sizeBytes: Buffer.byteLength(JSON.stringify(this.map.get(pathname))), uploadedAt: null,
    }));
    const files = [...this.files.entries()].map(([pathname, f]) => ({
      pathname, sizeBytes: f.bytes.length, uploadedAt: null,
    }));
    return [...json, ...files];
  }
  async deleteFiles(pathnames) {
    // Igual ao Blob: apaga arquivo e JSON (conta/pedido) pelo pathname.
    for (const pathname of pathnames || []) {
      this.files.delete(pathname);
      this.map.delete(pathname);
    }
  }
  async openDownload(pathname, { range } = {}) {
    const file = this.files.get(pathname);
    if (!file) return null;
    const sizeBytes = file.bytes.length;
    const parsed = parseSingleRange(range, sizeBytes);
    if (parsed?.invalid) return { statusCode: 416, sizeBytes, contentType: file.contentType, stream: null };
    if (parsed?.unsatisfiable) return { statusCode: 416, sizeBytes, contentType: file.contentType, stream: null };
    const start = parsed?.start ?? 0;
    const end = parsed?.end ?? sizeBytes - 1;
    const bytes = sizeBytes === 0 ? Buffer.alloc(0) : file.bytes.subarray(start, end + 1);
    return {
      statusCode: parsed ? 206 : 200,
      stream: new Blob([bytes]).stream(),
      sizeBytes,
      contentType: file.contentType,
      contentLength: bytes.length,
      contentRange: parsed ? `bytes ${start}-${end}/${sizeBytes}` : null,
    };
  }
}

export class BlobStore {
  constructor({ token = process.env.BLOB_READ_WRITE_TOKEN } = {}) {
    this.token = token || undefined; // sem token, o SDK usa OIDC (BLOB_STORE_ID)
    this.sdk = null;
  }
  async load() {
    if (!this.sdk) this.sdk = await import('@vercel/blob');
    return this.sdk;
  }
  opts(extra = {}) {
    return { access: 'private', ...(this.token ? { token: this.token } : {}), ...extra };
  }
  async getJson(path) {
    const { get } = await this.load();
    const result = await get(path, this.opts({ useCache: false }));
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    return text ? JSON.parse(text) : null;
  }
  async putJson(path, value, { allowOverwrite = true } = {}) {
    const { put } = await this.load();
    await put(path, JSON.stringify(value), this.opts({
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite,
      cacheControlMaxAge: 60,
    }));
  }
  async listJsonPaths(prefix) {
    const { list } = await this.load();
    const paths = [];
    let cursor;
    do {
      const page = await list({
        ...(this.token ? { token: this.token } : {}),
        prefix, cursor, limit: 1000,
      });
      for (const blob of page.blobs || []) {
        if (blob.pathname?.startsWith(prefix)) paths.push(blob.pathname);
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return paths.sort();
  }
  async listAllFiles() {
    const { list } = await this.load();
    const files = [];
    let cursor;
    do {
      const page = await list({ ...(this.token ? { token: this.token } : {}), cursor, limit: 1000 });
      for (const blob of page.blobs || []) {
        files.push({ pathname: blob.pathname, sizeBytes: blob.size || 0, uploadedAt: blob.uploadedAt || null });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return files;
  }
  async deleteFiles(pathnames) {
    const list = [...new Set((pathnames || []).filter(Boolean))];
    if (!list.length) return;
    const { del } = await this.load();
    // del aceita pathname(s); token só quando configurado (senão OIDC).
    await del(list, this.token ? { token: this.token } : {});
  }
  async headFile(pathname) {
    const { head } = await this.load();
    try {
      const result = await head(pathname, this.opts());
      return {
        pathname: result.pathname,
        sizeBytes: result.size,
        contentType: result.contentType,
      };
    } catch {
      return null;
    }
  }
  async signedDownloadUrl(pathname, expiresAtMs) {
    const { issueSignedToken, presignUrl } = await this.load();
    const validUntil = expiresAtMs; // SDK usa ms desde epoch
    const signed = await issueSignedToken(this.opts({
      pathname,
      operations: ['get'],
      validUntil,
    }));
    // Download mantém cache do CDN (useCache padrão): o pathname do produto é
    // imutável (admin gera nome novo a cada upload) e furar o cache gastaria
    // transferência de origem sem necessidade. JSON usa useCache:false acima.
    const { presignedUrl } = await presignUrl(signed, {
      operation: 'get',
      pathname,
      access: 'private',
      validUntil,
    });
    return presignedUrl;
  }
  async openDownload(pathname, { range, ifRange, expiresAtMs } = {}) {
    // A URL assinada do Blob não aceita Content-Disposition attachment.
    // Ela fica só no servidor: buscamos o arquivo privado (com Range, quando
    // o aparelho pede retomada) e a rota do site entrega como anexo.
    const signedUrl = await this.signedDownloadUrl(pathname, expiresAtMs);
    const headers = { 'accept-encoding': 'identity' };
    if (range) headers.range = range;
    if (ifRange) headers['if-range'] = ifRange;
    const response = await fetch(signedUrl, { headers, redirect: 'follow' });
    if (response.status === 404) return null;
    if (![200, 206, 416].includes(response.status)) {
      const error = new Error('download_upstream_failed');
      error.code = `download_upstream_${response.status}`;
      throw error;
    }
    const contentRange = response.headers.get('content-range');
    const total = contentRange?.match(/\/(\d+)$/)?.[1];
    const contentLength = Number(response.headers.get('content-length'));
    return {
      statusCode: response.status,
      stream: response.status === 416 ? null : response.body,
      sizeBytes: total ? Number(total) : (response.status === 200 && Number.isFinite(contentLength) ? contentLength : null),
      contentType: response.headers.get('content-type') || contentTypeForPathname(pathname),
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      contentRange,
      etag: response.headers.get('etag'),
    };
  }
}

// Site de teste: tudo que escreve vai para o prefixo site-teste/ do mesmo
// Blob (contas, pedidos, catálogo editado), sem tocar nos dados oficiais.
// Catálogo/cupons oficiais são lidos como base (só leitura) para o teste ser
// igual à loja; capas oficiais também (já são públicas na vitrine). O arquivo
// pago NUNCA é entregue no teste: baixar devolve um arquivinho de teste.
export class TestSiteStore {
  constructor(inner, prefix = 'site-teste/') { this.inner = inner; this.prefix = prefix; }
  async getJson(path) {
    const value = await this.inner.getJson(this.prefix + path);
    if (value !== null && value !== undefined) return value;
    if (path === 'system/catalog.json' || path === 'system/coupons.json') {
      return this.inner.getJson(path);
    }
    return null;
  }
  async putJson(path, value, options) { return this.inner.putJson(this.prefix + path, value, options); }
  async listJsonPaths(prefix) {
    const paths = await this.inner.listJsonPaths(this.prefix + prefix);
    return paths.map((path) => path.slice(this.prefix.length));
  }
  async signedDownloadUrl() { return 'https://downloads.invalid/site-teste'; }
  async headFile(pathname) {
    if (pathname.startsWith('products/covers/')) return this.inner.headFile(pathname);
    return { pathname, sizeBytes: 29, contentType: contentTypeForPathname(pathname) };
  }
  async listAllFiles() {
    const files = await this.inner.listAllFiles();
    return files.filter((f) => f.pathname.startsWith(this.prefix))
      .map((f) => ({ ...f, pathname: f.pathname.slice(this.prefix.length) }));
  }
  async deleteFiles(pathnames) {
    // Só apaga cópias do teste; arquivo/capa oficiais nunca são apagados.
    const own = [...new Set((pathnames || []).filter(Boolean))]
      .map((pathname) => this.prefix + pathname);
    if (own.length) await this.inner.deleteFiles(own);
  }
  async openDownload(pathname, options = {}) {
    if (pathname.startsWith('products/covers/')) return this.inner.openDownload(pathname, options);
    const bytes = Buffer.from('Arquivo de teste Pretty Poison\n');
    return {
      statusCode: 200, stream: new Blob([bytes]).stream(),
      sizeBytes: bytes.length, contentType: contentTypeForPathname(pathname),
      contentLength: bytes.length, contentRange: null,
    };
  }
}

export function createStore(env = process.env) {
  if (isTestSiteEnv(env)) {
    return new TestSiteStore(new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN }));
  }
  if (env.STORE_DRIVER === 'memory') {
    if (env.VERCEL_ENV === 'production') throw new Error('memory_store_in_production');
    return new MemoryStore();
  }
  return new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
}
