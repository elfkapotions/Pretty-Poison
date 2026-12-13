// Adaptador de persistência.
// Interface usada pelo domínio:
//   getJson(path) -> objeto | null
//   putJson(path, objeto) -> void
//   signedDownloadUrl(pathname, expiresAtMs) -> string
// Em produção, catálogo/pedidos/grants ficam como JSON no Blob PRIVADO e os
// arquivos pagos também. Em testes/dev local, MemoryStore substitui tudo.

export class MemoryStore {
  constructor(seed = {}) {
    this.map = new Map(Object.entries(structuredClone(seed)));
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
}

export function createStore(env = process.env) {
  if (env.STORE_DRIVER === 'memory') {
    if (env.VERCEL_ENV === 'production') throw new Error('memory_store_in_production');
    return new MemoryStore();
  }
  return new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
}
