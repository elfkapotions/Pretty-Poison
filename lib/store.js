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
  async putFile(pathname, body, { contentType, allowOverwrite = false } = {}) {
    if (!allowOverwrite && this.files.has(pathname)) throw new Error('blob_already_exists');
    const bytes = Buffer.isBuffer(body) ? body : Buffer.from(await new Response(body).arrayBuffer());
    this.files.set(pathname, { bytes, contentType: contentType || contentTypeForPathname(pathname) });
    return { pathname };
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
  async putFile(pathname, body, { contentType, allowOverwrite = false } = {}) {
    const { put } = await this.load();
    await put(pathname, body, this.opts({
      contentType: contentType || contentTypeForPathname(pathname),
      addRandomSuffix: false,
      allowOverwrite,
      cacheControlMaxAge: 60,
    }));
    return { pathname };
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

// Cloudflare R2: mesma interface do Blob privado. O bucket nunca é público;
// capas e downloads saem só pelas rotas da loja, como hoje.
export class R2Store {
  constructor(bucket) {
    if (!bucket) throw new Error('r2_bucket_not_bound');
    this.bucket = bucket;
  }
  async getJson(path) {
    const object = await this.bucket.get(path);
    if (!object) return null;
    const text = await object.text();
    return text ? JSON.parse(text) : null;
  }
  async putJson(path, value, { allowOverwrite = true } = {}) {
    if (!allowOverwrite && await this.bucket.head(path)) throw new Error('blob_already_exists');
    await this.bucket.put(path, JSON.stringify(value), {
      httpMetadata: { contentType: 'application/json' },
    });
  }
  async listJsonPaths(prefix) {
    const paths = [];
    let cursor;
    do {
      const page = await this.bucket.list({ prefix, cursor, limit: 1000 });
      for (const object of page.objects || []) {
        if (object.key?.startsWith(prefix)) paths.push(object.key);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return paths.sort();
  }
  async putFile(pathname, body, { contentType, allowOverwrite = false } = {}) {
    if (!allowOverwrite && await this.bucket.head(pathname)) throw new Error('blob_already_exists');
    await this.bucket.put(pathname, body, {
      httpMetadata: { contentType: contentType || contentTypeForPathname(pathname) },
    });
    return { pathname };
  }
  async deleteFiles(pathnames) {
    const list = [...new Set((pathnames || []).filter(Boolean))];
    if (list.length) await this.bucket.delete(list);
  }
  async headFile(pathname) {
    const object = await this.bucket.head(pathname);
    if (!object) return null;
    return {
      pathname,
      sizeBytes: object.size,
      contentType: object.httpMetadata?.contentType || contentTypeForPathname(pathname),
    };
  }
  async openDownload(pathname, { range } = {}) {
    const head = await this.headFile(pathname);
    if (!head) return null;
    const parsed = parseSingleRange(range, head.sizeBytes);
    if (parsed?.invalid || parsed?.unsatisfiable) {
      return { statusCode: 416, sizeBytes: head.sizeBytes, contentType: head.contentType, stream: null };
    }
    const object = parsed
      ? await this.bucket.get(pathname, { range: { offset: parsed.start, length: parsed.end - parsed.start + 1 } })
      : await this.bucket.get(pathname);
    if (!object) return null;
    return {
      statusCode: parsed ? 206 : 200,
      stream: object.body,
      sizeBytes: head.sizeBytes,
      contentType: head.contentType,
      contentLength: parsed ? parsed.end - parsed.start + 1 : head.sizeBytes,
      contentRange: parsed ? `bytes ${parsed.start}-${parsed.end}/${head.sizeBytes}` : null,
      etag: object.httpEtag,
    };
  }
}

export function createStore(env = process.env, bucket) {
  if (env.STORE_DRIVER === 'memory') {
    if (env.VERCEL_ENV === 'production' || env.APP_ENV === 'production') {
      throw new Error('memory_store_in_production');
    }
    return new MemoryStore();
  }
  if (env.STORE_DRIVER === 'r2') return new R2Store(bucket || env.STORE);
  return new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
}
