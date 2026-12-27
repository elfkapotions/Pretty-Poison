// Migração temporária Vercel Blob -> Cloudflare R2, servidor para servidor.
// Só funciona com MIGRATION_ENABLED=true e a senha do Admin no cabeçalho.
// Não devolve nomes de arquivos nem dados de clientes: só contagens.
// Depois da migração, apagar MIGRATION_ENABLED e BLOB_READ_WRITE_TOKEN
// dos segredos da Cloudflare.
import { BlobStore, R2Store } from '../lib/store.js';
import { safeEqual } from '../lib/crypto.js';

export async function migrateFromVercel(request, env) {
  if (env.MIGRATION_ENABLED !== 'true') {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }
  const password = request.headers.get('x-admin-password') || '';
  if (!safeEqual(password, env.ADMIN_PASSWORD || '')) {
    return Response.json({ error: 'admin_unauthorized' }, { status: 401 });
  }
  if (!env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: 'blob_token_not_configured' }, { status: 503 });
  }
  const body = await request.json().catch(() => ({}));
  const overwriteJson = body?.overwriteJson === true;
  const source = new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
  const target = new R2Store(env.STORE);
  const paths = await source.listJsonPaths('');
  const result = { total: paths.length, jsonCopied: 0, jsonSkipped: 0, filesCopied: 0, filesSkipped: 0, bytes: 0 };
  for (const path of paths) {
    if (path.endsWith('.json')) {
      const existing = await target.getJson(path);
      if (existing && !overwriteJson) { result.jsonSkipped += 1; continue; }
      const value = await source.getJson(path);
      if (value === null) { result.jsonSkipped += 1; continue; }
      await target.putJson(path, value);
      result.jsonCopied += 1;
    } else {
      const head = await source.headFile(path);
      if (!head) { result.filesSkipped += 1; continue; }
      const existing = await target.headFile(path);
      if (existing && existing.sizeBytes === head.sizeBytes) { result.filesSkipped += 1; continue; }
      const opened = await source.openDownload(path, {
        expiresAtMs: Date.now() + 15 * 60_000,
      });
      if (!opened?.stream) { result.filesSkipped += 1; continue; }
      await target.putFile(path, opened.stream, {
        contentType: head.contentType,
        allowOverwrite: true,
      });
      result.filesCopied += 1;
      result.bytes += head.sizeBytes || 0;
    }
  }
  return Response.json({ ok: true, ...result });
}
