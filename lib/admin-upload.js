import {
  ALLOWED_COVER_TYPES, ALLOWED_FILE_TYPES, DomainError, MAX_COVER_BYTES, isCoverPathname,
} from './domain.js';
import { requireAdmin } from './admin.js';
import { handleError, methodGuard, readJson, sendJson } from './http.js';

// Upload direto do navegador para o Blob privado via URL pré-assinada.
// O arquivo NÃO passa pela Function (evita limite de body) e nunca é público.
export async function adminUploadHandler(req, res, ctx) {
  try {
    // Envio direto (Cloudflare R2 e também Vercel): arquivo em stream para o
    // armazenamento privado, só com sessão do Admin.
    if (req.method === 'PUT') {
      await requireAdmin(req, ctx.env, Date.now(), ctx.store);
      const url = new URL(req.url || '/', 'https://local.invalid');
      const pathname = url.searchParams.get('pathname') || '';
      if (!/^products\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(pathname)
          || pathname.includes('..') || pathname.includes('//')) {
        throw new DomainError('invalid_file_path');
      }
      const isCover = isCoverPathname(pathname);
      const contentType = String(req.headers?.['content-type'] || '').split(';')[0].trim();
      const allowed = isCover ? [...ALLOWED_COVER_TYPES] : [...ALLOWED_FILE_TYPES];
      if (!allowed.includes(contentType)) throw new DomainError('invalid_file_type');
      const size = Number(req.headers?.['content-length']);
      const maximum = isCover ? MAX_COVER_BYTES : ctx.config.maxFileBytes;
      if (Number.isFinite(size) && size > maximum) throw new DomainError('file_too_large', 413);
      const body = req.rawBodyStream || req;
      await ctx.store.putFile(pathname, body, { contentType, allowOverwrite: false });
      sendJson(res, 200, { pathname, contentType });
      return;
    }
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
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
        if (!/^products\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(pathname)
            || pathname.includes('..') || pathname.includes('//')) {
          throw new DomainError('invalid_file_path');
        }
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
