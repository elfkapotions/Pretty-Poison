// Migração temporária Vercel Blob -> Netlify Blobs, servidor para servidor.
// Só funciona com MIGRATION_ENABLED=true e a senha do Admin no cabeçalho.
// Não devolve nomes de arquivos nem dados de clientes: só contagens e um
// cursor numérico. A Function da Netlify tem ~60s, então a cópia anda em
// lotes: quem chama repete com o nextCursor até done=true. Pedaço já
// copiado é pulado, então repetir é seguro.
// Depois da migração, apagar MIGRATION_ENABLED e BLOB_READ_WRITE_TOKEN
// das variáveis da Netlify.
import { BlobStore } from '../lib/store.js';
import { safeEqual, verifyPassword } from '../lib/crypto.js';
import { getAdminAuth, verifyAdminPassword } from '../lib/admin.js';
import { clientKey, rateLimit } from '../lib/rate-limit.js';

const PART_BYTES = 4 * 1024 * 1024;
const TIME_BUDGET_MS = 40_000;

async function passwordOk(password, env, source, target) {
  if (!password) return false;
  // Senha atual pode estar como hash (trocada pelo link) na origem ou já
  // copiada no destino; a variável ADMIN_PASSWORD é o reserva inicial.
  const targetOk = await verifyAdminPassword({ store: target, password, env })
    .catch(() => false);
  if (targetOk) return true;
  const sourceAuth = await getAdminAuth(source).catch(() => null);
  if (sourceAuth?.passwordHash) {
    return verifyPassword(password, sourceAuth.passwordHash).catch(() => false);
  }
  return safeEqual(password, env.ADMIN_PASSWORD || '');
}

export async function migrateFromVercel(request, env, target) {
  if (env.MIGRATION_ENABLED !== 'true') {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }
  const headers = Object.fromEntries(request.headers);
  const fakeReq = {
    headers,
    socket: { remoteAddress: headers['x-nf-client-connection-ip'] || 'unknown' },
  };
  if (!rateLimit(clientKey(fakeReq, 'migrate'), { limit: 300, windowMs: 60 * 60_000 })) {
    return Response.json({ error: 'rate_limited' }, { status: 429 });
  }
  if (!env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: 'blob_token_not_configured' }, { status: 503 });
  }
  const source = new BlobStore({ token: env.BLOB_READ_WRITE_TOKEN });
  const password = request.headers.get('x-admin-password') || '';
  if (!await passwordOk(password, env, source, target)) {
    return Response.json({ error: 'admin_unauthorized' }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const overwriteJson = body?.overwriteJson === true;
  const cursorMatch = /^(\d+)(?::(\d+))?$/.exec(String(body?.cursor ?? '0'));
  let startIndex = cursorMatch ? Number(cursorMatch[1]) : 0;
  let startPart = cursorMatch?.[2] ? Number(cursorMatch[2]) : 0;
  const startedAt = Date.now();
  const paths = await source.listJsonPaths('');
  const result = {
    total: paths.length, jsonCopied: 0, jsonSkipped: 0,
    filesCopied: 0, filesSkipped: 0, partsCopied: 0, partsSkipped: 0,
    bytes: 0, errors: 0,
  };
  for (let i = startIndex; i < paths.length; i += 1) {
    const path = paths[i];
    const firstPart = i === startIndex ? startPart : 0;
    try {
      if (path.endsWith('.json')) {
        const existing = await target.getJson(path);
        if (existing && !overwriteJson) { result.jsonSkipped += 1; continue; }
        const value = await source.getJson(path);
        if (value === null) { result.jsonSkipped += 1; continue; }
        await target.putJson(path, value);
        result.jsonCopied += 1;
        continue;
      }
      const head = await source.headFile(path);
      if (!head) { result.filesSkipped += 1; continue; }
      const existing = await target.headFile(path);
      if (existing && existing.sizeBytes === head.sizeBytes) {
        result.filesSkipped += 1;
        continue;
      }
      if (existing && firstPart === 0) await target.deleteFiles([path]);
      const parts = Math.max(1, Math.ceil(head.sizeBytes / PART_BYTES));
      for (let part = firstPart; part < parts; part += 1) {
        if (Date.now() - startedAt > TIME_BUDGET_MS) {
          return Response.json({
            ok: true, done: false, nextCursor: `${i}:${part}`, ...result,
          });
        }
        const start = part * PART_BYTES;
        const end = Math.min(head.sizeBytes, start + PART_BYTES) - 1;
        const expected = head.sizeBytes === 0 ? 0 : end - start + 1;
        const already = await target.headFilePart(path, part);
        if (already && already.sizeBytes === expected) {
          result.partsSkipped += 1;
          continue;
        }
        let bytes;
        if (expected === 0) {
          bytes = Buffer.alloc(0);
        } else {
          const opened = await source.openDownload(path, {
            range: `bytes=${start}-${end}`,
            expiresAtMs: Date.now() + 15 * 60_000,
          });
          if (!opened?.stream || opened.statusCode !== 206) {
            throw new Error('migration_range_failed');
          }
          bytes = Buffer.from(await new Response(opened.stream).arrayBuffer());
          if (bytes.length !== expected) throw new Error('migration_part_size_mismatch');
        }
        await target.putFilePart(path, part, bytes);
        result.partsCopied += 1;
      }
      await target.completeFileUpload(path, {
        contentType: head.contentType, sizeBytes: head.sizeBytes, parts,
      });
      result.filesCopied += 1;
      result.bytes += head.sizeBytes || 0;
    } catch {
      result.errors += 1;
    }
    if (Date.now() - startedAt > TIME_BUDGET_MS && i + 1 < paths.length) {
      return Response.json({
        ok: true, done: false, nextCursor: `${i + 1}:0`, ...result,
      });
    }
  }
  return Response.json({ ok: true, done: true, nextCursor: null, ...result });
}
