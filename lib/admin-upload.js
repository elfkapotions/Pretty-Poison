import {
  ALLOWED_COVER_TYPES, ALLOWED_FILE_TYPES, DomainError, MAX_COVER_BYTES, isCoverPathname,
} from './domain.js';
import { requireAdmin } from './admin.js';
import { handleError, methodGuard, readJson, readRawBody, sendJson } from './http.js';

// Teto de cada pedaço que o navegador manda: a Function da Netlify recebe
// no máximo ~4,5 MB binários por pedido, então o Admin fatia em 3 MiB e
// aqui aceitamos até 4 MiB por pedaço, com folga.
export const MAX_UPLOAD_PART_BYTES = 4 * 1024 * 1024;

function validatePathname(pathname) {
  if (!/^products\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(pathname)
      || pathname.includes('..') || pathname.includes('//')) {
    throw new DomainError('invalid_file_path');
  }
}

function validateContentType(pathname, contentType) {
  const allowed = isCoverPathname(pathname)
    ? [...ALLOWED_COVER_TYPES]
    : [...ALLOWED_FILE_TYPES];
  if (!allowed.includes(contentType)) throw new DomainError('invalid_file_type');
}

function maximumFor(ctx, pathname) {
  return isCoverPathname(pathname) ? MAX_COVER_BYTES : ctx.config.maxFileBytes;
}

// Upload do Admin, só com sessão da dona. Na Netlify o arquivo sobe em
// pedaços (PUT ?pathname=...&part=N) e fecha com POST complete-upload;
// na Vercel continua o fluxo antigo de URL pré-assinada do Blob.
export async function adminUploadHandler(req, res, ctx) {
  try {
    if (req.method === 'PUT') {
      await requireAdmin(req, ctx.env, Date.now(), ctx.store);
      const url = new URL(req.url || '/', 'https://local.invalid');
      const pathname = url.searchParams.get('pathname') || '';
      validatePathname(pathname);
      const contentType = String(req.headers?.['content-type'] || '').split(';')[0].trim();
      validateContentType(pathname, contentType);
      const maximum = maximumFor(ctx, pathname);
      const partParam = url.searchParams.get('part');
      if (partParam !== null) {
        // Um pedaço do arquivo. O total declarado é conferido no fechamento.
        if (typeof ctx.store.putFilePart !== 'function') {
          throw new DomainError('chunked_upload_not_supported', 501);
        }
        const index = Number(partParam);
        const declaredTotal = Number(url.searchParams.get('size'));
        if (!Number.isInteger(index) || index < 0 || index > 999999) {
          throw new DomainError('invalid_part_index');
        }
        if (!Number.isInteger(declaredTotal) || declaredTotal <= 0
            || declaredTotal > maximum) {
          throw new DomainError('file_too_large', 413);
        }
        const bytes = await readRawBody(req, MAX_UPLOAD_PART_BYTES);
        if (bytes.length === 0) throw new DomainError('empty_part');
        const saved = await ctx.store.putFilePart(pathname, index, bytes);
        sendJson(res, 200, { pathname, part: index, sizeBytes: saved.sizeBytes });
        return;
      }
      // Arquivo inteiro num PUT só (pequeno): mesmo caminho de antes.
      const size = Number(req.headers?.['content-length']);
      if (Number.isFinite(size) && size > maximum) {
        throw new DomainError('file_too_large', 413);
      }
      const body = req.rawBodyStream || req;
      await ctx.store.putFile(pathname, body, { contentType, allowOverwrite: false });
      sendJson(res, 200, { pathname, contentType });
      return;
    }
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
    if (body?.action === 'complete-upload') {
      await requireAdmin(req, ctx.env, Date.now(), ctx.store);
      const pathname = String(body.pathname || '');
      validatePathname(pathname);
      const contentType = String(body.contentType || '').split(';')[0].trim();
      validateContentType(pathname, contentType);
      const sizeBytes = Number(body.sizeBytes);
      const parts = Number(body.parts);
      if (!Number.isInteger(sizeBytes) || sizeBytes <= 0
          || sizeBytes > maximumFor(ctx, pathname)) {
        throw new DomainError('file_too_large', 413);
      }
      if (!Number.isInteger(parts) || parts < 1 || parts > 100000
          || typeof ctx.store.completeFileUpload !== 'function') {
        throw new DomainError('incomplete_upload');
      }
      try {
        const done = await ctx.store.completeFileUpload(pathname, {
          contentType, sizeBytes, parts,
        });
        sendJson(res, 200, done);
      } catch (error) {
        if (error?.message === 'incomplete_upload') {
          throw new DomainError('incomplete_upload', 409);
        }
        if (error?.message === 'blob_already_exists') {
          throw new DomainError('blob_already_exists', 409);
        }
        throw error;
      }
      return;
    }
    const isGenerate = body?.type === 'blob.generate-presigned-url';
    if (isGenerate) await requireAdmin(req, ctx.env, Date.now(), ctx.store);
    if (!ctx.env.BLOB_WEBHOOK_PUBLIC_KEY && !process.env.BLOB_WEBHOOK_PUBLIC_KEY) {
      throw new DomainError('blob_webhook_public_key_not_configured', 503);
    }
    const { handleUploadPresigned } = await import('@vercel/blob/client');
    const { issueSignedToken } = await import('@vercel/blob');
    const result = await handleUploadPresigned({
      body,
      request: req,
      webhookPublicKey: ctx.env.BLOB_WEBHOOK_PUBLIC_KEY || process.env.BLOB_WEBHOOK_PUBLIC_KEY,
      getSignedToken: async (pathname) => {
        validatePathname(pathname);
        // Capa (imagem) tem tipos e tamanho próprios; áudio/vídeo seguem como antes.
        const isCover = isCoverPathname(pathname);
        const allowedContentTypes = isCover ? [...ALLOWED_COVER_TYPES] : [...ALLOWED_FILE_TYPES];
        const maximumSizeInBytes = isCover ? MAX_COVER_BYTES : ctx.config.maxFileBytes;
        const token = await issueSignedToken({
          pathname,
          operations: ['put'],
          allowedContentTypes,
          maximumSizeInBytes,
          validUntil: Date.now() + 60 * 60_000,
        });
        return {
          token,
          urlOptions: {
            allowedContentTypes,
            maximumSizeInBytes,
            addRandomSuffix: false,
            allowOverwrite: false,
            cacheControlMaxAge: 60,
          },
        };
      },
    });
    sendJson(res, 200, result);
  } catch (error) { handleError(res, error); }
}
