import { ALLOWED_FILE_TYPES, DomainError } from './domain.js';
import { requireAdmin } from './admin.js';
import { handleError, methodGuard, readJson, sendJson } from './http.js';

// Upload direto do navegador para o Blob privado via URL pré-assinada.
// O arquivo NÃO passa pela Function (evita limite de body) e nunca é público.
export async function adminUploadHandler(req, res, ctx) {
  try {
    if (!methodGuard(req, res, ['POST'])) return;
    const body = await readJson(req);
    const isGenerate = body?.type === 'blob.generate-presigned-url';
    if (isGenerate) requireAdmin(req, ctx.env);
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
        const token = await issueSignedToken({
          pathname,
          operations: ['put'],
          allowedContentTypes: [...ALLOWED_FILE_TYPES],
          maximumSizeInBytes: ctx.config.maxFileBytes,
          validUntil: Date.now() + 60 * 60_000,
        });
        return {
          token,
          urlOptions: {
            allowedContentTypes: [...ALLOWED_FILE_TYPES],
            maximumSizeInBytes: ctx.config.maxFileBytes,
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
