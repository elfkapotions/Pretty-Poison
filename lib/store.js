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
    this.parts = new Map();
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
  async putFilePart(pathname, index, bytes) {
    if (this.files.has(pathname)) throw new Error('blob_already_exists');
    const buf = Buffer.isBuffer(bytes) ? Buffer.from(bytes) : Buffer.from(bytes || []);
    this.parts.set(`${pathname}#${index}`, buf);
    return { pathname, index, sizeBytes: buf.length };
  }
  async headFilePart(pathname, index) {
    const buf = this.parts.get(`${pathname}#${index}`);
    return buf ? { pathname, index, sizeBytes: buf.length } : null;
  }
  async completeFileUpload(pathname, { contentType, sizeBytes, parts } = {}) {
    if (this.files.has(pathname)) throw new Error('blob_already_exists');
    const chunks = [];
    let total = 0;
    for (let i = 0; i < parts; i += 1) {
      const buf = this.parts.get(`${pathname}#${i}`);
      if (!buf) throw new Error('incomplete_upload');
      chunks.push(buf); total += buf.length;
    }
    if (total !== sizeBytes) throw new Error('incomplete_upload');
    this.files.set(pathname, {
      bytes: Buffer.concat(chunks),
      contentType: contentType || contentTypeForPathname(pathname),
    });
    for (let i = 0; i < parts; i += 1) this.parts.delete(`${pathname}#${i}`);
    return { pathname, sizeBytes, contentType: contentType || contentTypeForPathname(pathname) };
  }
  async deleteFiles(pathnames) {
    // Igual ao Blob: apaga arquivo e JSON (conta/pedido) pelo pathname.
    for (const pathname of pathnames || []) {
      this.files.delete(pathname);
      this.map.delete(pathname);
      for (const key of [...this.parts.keys()]) {
        if (key.startsWith(`${pathname}#`)) this.parts.delete(key);
      }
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

// Netlify Blobs: mesma interface do Blob privado da Vercel. A store é
// site-wide (persiste entre deploys) e nunca é pública: capas e downloads
// saem só pelas rotas da loja, como hoje.
//
// Arquivo grande é guardado em pedaços porque a Function da Netlify tem
// limites por pedido/resposta (recebe ~4,5 MB binários e entrega até
// 20 MB em streaming). O pathname guarda um manifesto JSON pequeno
// (tamanho, tipo e tamanho de cada pedaço) e os pedaços ficam em
// "<pathname>.pp-part-000000", "<pathname>.pp-part-000001", ...
// Para o resto da loja nada muda: headFile/openDownload/deleteFiles
// enxergam um arquivo só, e o download entrega no máximo
// NETLIFY_DOWNLOAD_CHUNK_BYTES por resposta (206 + Content-Range), então
// o navegador pede os pedaços seguintes sozinho até completar.
export const NETLIFY_DOWNLOAD_CHUNK_BYTES = 12 * 1024 * 1024;
const NETLIFY_PART_BYTES = 4 * 1024 * 1024;
const partKey = (pathname, index) => `${pathname}.pp-part-${String(index).padStart(6, '0')}`;
const PART_KEY_RE = /\.pp-part-\d{6}$/;

async function* bodyChunks(body) {
  if (body === null || body === undefined) return;
  if (typeof body === 'string') { yield Buffer.from(body); return; }
  if (Buffer.isBuffer(body) || body instanceof Uint8Array) { yield Buffer.from(body); return; }
  if (body instanceof ArrayBuffer) { yield Buffer.from(body); return; }
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    yield Buffer.from(await body.arrayBuffer());
    return;
  }
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.length) yield Buffer.from(value);
    }
    return;
  }
  // Stream do Node ou qualquer iterável assíncrono de pedaços.
  for await (const chunk of body) {
    if (chunk?.length) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  }
}

export class NetlifyBlobsStore {
  // blobStore injetável para testes; em produção abre a store do site com
  // consistência forte (conta/pedido gravado precisa ser lido na hora).
  constructor(blobStore = null) {
    this.blobStore = blobStore;
  }
  async store() {
    if (!this.blobStore) {
      const { getStore } = await import('@netlify/blobs');
      this.blobStore = getStore({ name: 'pretty-poison-files', consistency: 'strong' });
    }
    return this.blobStore;
  }
  async manifest(pathname) {
    const store = await this.store();
    const result = await store.getWithMetadata(pathname, { type: 'text' }).catch(() => null);
    if (!result?.data) return null;
    try {
      const parsed = JSON.parse(result.data);
      return parsed?.ppFileManifest === 1 ? { ...parsed, etag: result.etag || null } : null;
    } catch { return null; }
  }
  async getJson(path) {
    const store = await this.store();
    const text = await store.get(path, { type: 'text' });
    if (!text) return null;
    const parsed = JSON.parse(text);
    // Manifesto de arquivo não é documento JSON da loja.
    return parsed?.ppFileManifest === 1 ? null : parsed;
  }
  async putJson(path, value, { allowOverwrite = true } = {}) {
    const store = await this.store();
    const result = await store.set(path, JSON.stringify(value), {
      metadata: { contentType: 'application/json' },
      ...(allowOverwrite ? {} : { onlyIfNew: true }),
    });
    if (result && result.modified === false) throw new Error('blob_already_exists');
  }
  async listJsonPaths(prefix) {
    const store = await this.store();
    const { blobs } = await store.list({ prefix });
    return (blobs || [])
      .map((blob) => blob.key)
      .filter((key) => key?.startsWith(prefix) && !PART_KEY_RE.test(key))
      .sort();
  }
  async putFilePart(pathname, index, bytes) {
    if (!Number.isInteger(index) || index < 0 || index > 999999) {
      throw new Error('invalid_part_index');
    }
    if (await this.manifest(pathname)) throw new Error('blob_already_exists');
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
    const store = await this.store();
    await store.set(partKey(pathname, index), buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), {
      metadata: { sizeBytes: buf.length },
    });
    return { pathname, index, sizeBytes: buf.length };
  }
  async headFilePart(pathname, index) {
    const store = await this.store();
    const meta = await store.getMetadata(partKey(pathname, index)).catch(() => null);
    if (!meta) return null;
    const sizeBytes = Number(meta.metadata?.sizeBytes);
    return { pathname, index, sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : null };
  }
  async completeFileUpload(pathname, { contentType, sizeBytes, parts } = {}) {
    if (!Number.isInteger(parts) || parts < 1 || parts > 100000
        || !Number.isInteger(sizeBytes) || sizeBytes < 0) {
      throw new Error('incomplete_upload');
    }
    if (await this.manifest(pathname)) throw new Error('blob_already_exists');
    const partSizes = [];
    let total = 0;
    for (let i = 0; i < parts; i += 1) {
      const head = await this.headFilePart(pathname, i);
      if (!head || !Number.isFinite(head.sizeBytes)) throw new Error('incomplete_upload');
      partSizes.push(head.sizeBytes);
      total += head.sizeBytes;
    }
    if (total !== sizeBytes) throw new Error('incomplete_upload');
    const manifest = {
      ppFileManifest: 1,
      contentType: contentType || contentTypeForPathname(pathname),
      sizeBytes,
      partSizes,
    };
    const store = await this.store();
    const result = await store.set(pathname, JSON.stringify(manifest), {
      metadata: { contentType: manifest.contentType, sizeBytes },
      onlyIfNew: true,
    });
    if (result && result.modified === false) throw new Error('blob_already_exists');
    return { pathname, sizeBytes, contentType: manifest.contentType };
  }
  async putFile(pathname, body, { contentType, allowOverwrite = false } = {}) {
    const existing = await this.manifest(pathname);
    if (existing && !allowOverwrite) throw new Error('blob_already_exists');
    if (existing) {
      // Sobrescrita (migração): apaga manifesto e pedaços antigos antes,
      // senão putFilePart recusaria por já existir arquivo completo.
      await this.deleteFiles([pathname]);
    }
    let index = 0;
    let total = 0;
    let pending = [];
    let pendingBytes = 0;
    const flush = async (force = false) => {
      while (pendingBytes >= NETLIFY_PART_BYTES || (force && pendingBytes > 0)) {
        const joined = Buffer.concat(pending);
        const slice = force && joined.length <= NETLIFY_PART_BYTES
          ? joined
          : joined.subarray(0, NETLIFY_PART_BYTES);
        await this.putFilePart(pathname, index, Buffer.from(slice));
        index += 1;
        const rest = joined.subarray(slice.length);
        pending = rest.length ? [Buffer.from(rest)] : [];
        pendingBytes = rest.length;
        if (force && pendingBytes === 0) break;
      }
    };
    for await (const chunk of bodyChunks(body)) {
      pending.push(chunk);
      pendingBytes += chunk.length;
      total += chunk.length;
      await flush();
    }
    await flush(true);
    if (index === 0) {
      await this.putFilePart(pathname, 0, Buffer.alloc(0));
      index = 1;
    }
    return this.completeFileUpload(pathname, {
      contentType, sizeBytes: total, parts: index,
    });
  }
  async deleteFiles(pathnames) {
    const store = await this.store();
    for (const pathname of [...new Set((pathnames || []).filter(Boolean))]) {
      const manifest = await this.manifest(pathname);
      if (manifest) {
        const keys = manifest.partSizes.map((_, i) => partKey(pathname, i));
        await Promise.all(keys.map((key) => store.delete(key)));
      }
      await store.delete(pathname);
    }
  }
  async headFile(pathname) {
    const manifest = await this.manifest(pathname);
    if (!manifest) return null;
    return {
      pathname,
      sizeBytes: manifest.sizeBytes,
      contentType: manifest.contentType || contentTypeForPathname(pathname),
    };
  }
  async openDownload(pathname, { range } = {}) {
    const manifest = await this.manifest(pathname);
    if (!manifest) return null;
    const sizeBytes = manifest.sizeBytes;
    const contentType = manifest.contentType || contentTypeForPathname(pathname);
    const parsed = parseSingleRange(range, sizeBytes);
    if (parsed?.invalid || parsed?.unsatisfiable) {
      return { statusCode: 416, sizeBytes, contentType, stream: null };
    }
    let start = parsed?.start ?? 0;
    let end = parsed?.end ?? sizeBytes - 1;
    // Teto por resposta da Function: entrega um pedaço e o navegador
    // continua com Range a partir do próximo byte (retomada normal).
    if (end - start + 1 > NETLIFY_DOWNLOAD_CHUNK_BYTES) {
      end = start + NETLIFY_DOWNLOAD_CHUNK_BYTES - 1;
    }
    const partial = sizeBytes > 0 && (start > 0 || end < sizeBytes - 1);
    const store = await this.store();
    const partSizes = manifest.partSizes;
    const stream = new ReadableStream({
      async start(controller) {
        try {
          let offset = 0;
          for (let i = 0; i < partSizes.length; i += 1) {
            const partStart = offset;
            const partEnd = offset + partSizes[i] - 1;
            offset += partSizes[i];
            if (partSizes[i] === 0 || partEnd < start) continue;
            if (partStart > end) break;
            const data = await store.get(partKey(pathname, i), { type: 'arrayBuffer' });
            if (!data) throw new Error('download_part_missing');
            const bytes = Buffer.from(data);
            const from = Math.max(0, start - partStart);
            const to = Math.min(bytes.length, end - partStart + 1);
            if (to > from) controller.enqueue(bytes.subarray(from, to));
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });
    return {
      statusCode: partial ? 206 : 200,
      stream: sizeBytes === 0 ? new Blob([]).stream() : stream,
      sizeBytes,
      contentType,
      contentLength: sizeBytes === 0 ? 0 : end - start + 1,
      contentRange: partial ? `bytes ${start}-${end}/${sizeBytes}` : null,
      etag: manifest.etag || undefined,
    };
  }
}

export function createStore(env = process.env, injectedStore = null) {
  if (injectedStore) return injectedStore;
  if (env.STORE_DRIVER === 'memory') {
    if (env.VERCEL_ENV === 'production' || env.APP_ENV === 'production') {
      throw new Error('memory_store_in_production');
    }
    return new MemoryStore();
  }
  if (env.STORE_DRIVER === 'netlify-blobs') return new NetlifyBlobsStore();
  return new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
}
