import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryStore, NETLIFY_DOWNLOAD_CHUNK_BYTES, NetlifyBlobsStore,
} from '../lib/store.js';
import { adminUploadHandler } from '../lib/admin-upload.js';
import { adminLoginWithStore } from '../lib/admin.js';
import { configFromEnv } from '../lib/domain.js';
import { createStripeAdapter } from '../lib/stripe.js';

// Fake fiel à API do @netlify/blobs usada pela loja.
function fakeBlobs() {
  const objects = new Map();
  return {
    objects,
    async get(key, { type } = {}) {
      const entry = objects.get(key);
      if (!entry) return null;
      if (type === 'arrayBuffer') {
        return entry.bytes.buffer.slice(
          entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength,
        );
      }
      if (type === 'stream') return new Blob([entry.bytes]).stream();
      return entry.bytes.toString('utf8');
    },
    async getWithMetadata(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return { data: entry.bytes.toString('utf8'), etag: '"fake"', metadata: entry.metadata };
    },
    async getMetadata(key) {
      const entry = objects.get(key);
      return entry ? { etag: '"fake"', metadata: entry.metadata } : null;
    },
    async set(key, data, options = {}) {
      if (options.onlyIfNew && objects.has(key)) return { modified: false };
      const bytes = typeof data === 'string'
        ? Buffer.from(data)
        : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      objects.set(key, { bytes, metadata: options.metadata || {} });
      return { modified: true, etag: '"fake"' };
    },
    async list({ prefix = '' } = {}) {
      return {
        blobs: [...objects.keys()]
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ key, etag: '"fake"' })),
        directories: [],
      };
    },
    async delete(key) { objects.delete(key); },
  };
}

test('NetlifyBlobsStore guarda JSON, lista sem pedaços e apaga', async () => {
  const blobs = fakeBlobs();
  const store = new NetlifyBlobsStore(blobs);
  await store.putJson('system/catalog.json', { products: [] });
  assert.deepEqual(await store.getJson('system/catalog.json'), { products: [] });
  await assert.rejects(
    () => store.putJson('system/catalog.json', {}, { allowOverwrite: false }),
    /blob_already_exists/,
  );
  await store.putFile('products/a/arquivo.mp4', Buffer.from('0123456789'), {
    contentType: 'video/mp4',
  });
  // Manifesto entra uma vez na lista; pedaço interno não aparece.
  assert.deepEqual(
    await store.listJsonPaths('products/'),
    ['products/a/arquivo.mp4'],
  );
  assert.equal(await store.getJson('products/a/arquivo.mp4'), null);
  assert.deepEqual(await store.headFile('products/a/arquivo.mp4'), {
    pathname: 'products/a/arquivo.mp4', sizeBytes: 10, contentType: 'video/mp4',
  });
  const opened = await store.openDownload('products/a/arquivo.mp4', { range: 'bytes=2-5' });
  assert.equal(opened.statusCode, 206);
  assert.equal(opened.contentRange, 'bytes 2-5/10');
  assert.equal(await new Response(opened.stream).text(), '2345');
  const invalid = await store.openDownload('products/a/arquivo.mp4', { range: 'bytes=99-100' });
  assert.equal(invalid.statusCode, 416);
  await store.deleteFiles(['products/a/arquivo.mp4', 'system/catalog.json']);
  assert.equal(await store.headFile('products/a/arquivo.mp4'), null);
  assert.equal(blobs.objects.size, 0);
});

test('download grande sai em pedaços de no máximo 12 MiB (teto da Function)', async () => {
  const store = new NetlifyBlobsStore(fakeBlobs());
  const total = NETLIFY_DOWNLOAD_CHUNK_BYTES + 12345;
  const bytes = Buffer.alloc(total, 7);
  await store.putFile('products/grande/video.mp4', bytes, { contentType: 'video/mp4' });
  const first = await store.openDownload('products/grande/video.mp4', {});
  assert.equal(first.statusCode, 206);
  assert.equal(first.contentLength, NETLIFY_DOWNLOAD_CHUNK_BYTES);
  assert.equal(
    first.contentRange,
    `bytes 0-${NETLIFY_DOWNLOAD_CHUNK_BYTES - 1}/${total}`,
  );
  const firstBytes = Buffer.from(await new Response(first.stream).arrayBuffer());
  assert.equal(firstBytes.length, NETLIFY_DOWNLOAD_CHUNK_BYTES);
  const rest = await store.openDownload('products/grande/video.mp4', {
    range: `bytes=${NETLIFY_DOWNLOAD_CHUNK_BYTES}-`,
  });
  assert.equal(rest.statusCode, 206);
  assert.equal(rest.contentLength, 12345);
  const restBytes = Buffer.from(await new Response(rest.stream).arrayBuffer());
  assert.equal(restBytes.length, 12345);
  assert.ok(Buffer.concat([firstBytes, restBytes]).equals(bytes));
});

test('upload em pedaços do Admin fecha e o arquivo fica baixável', async () => {
  const env = {
    TOKEN_SECRET: 'x'.repeat(40),
    ADMIN_PASSWORD: 'senha-admin-teste-123',
  };
  const store = new MemoryStore();
  const ctx = { env, config: configFromEnv(env), store };
  const token = await adminLoginWithStore({ store, password: env.ADMIN_PASSWORD, env });
  const makeRes = () => ({
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(chunk) { this.body = chunk || ''; },
  });
  const pathname = 'products/123-audio.mp4';
  for (const [index, chunk] of [[0, 'abcd'], [1, 'efghij']]) {
    const res = makeRes();
    await adminUploadHandler({
      method: 'PUT',
      url: `/api/admin/upload?pathname=${encodeURIComponent(pathname)}&part=${index}&size=10`,
      headers: {
        cookie: `pp_admin=${encodeURIComponent(token)}`,
        'content-type': 'video/mp4',
      },
      body: Buffer.from(chunk),
    }, res, ctx);
    assert.equal(res.statusCode, 200, res.body);
  }
  const res = makeRes();
  await adminUploadHandler({
    method: 'POST',
    url: '/api/admin/upload',
    headers: { cookie: `pp_admin=${encodeURIComponent(token)}` },
    body: {
      action: 'complete-upload', pathname, contentType: 'video/mp4', sizeBytes: 10, parts: 2,
    },
  }, res, ctx);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal((await store.headFile(pathname)).sizeBytes, 10);
  const opened = await store.openDownload(pathname, {});
  assert.equal(await new Response(opened.stream).text(), 'abcdefghij');
});

test('Stripe live só libera em produção, também fora da Vercel', () => {
  const live = { STRIPE_SECRET_KEY: 'sk_live_teste', STRIPE_WEBHOOK_SECRET: 'whsec_teste' };
  assert.equal(createStripeAdapter({ ...live, APP_ENV: 'production' }).enabled, true);
  assert.equal(createStripeAdapter({ ...live }).enabled, false);
  assert.equal(
    createStripeAdapter({
      STRIPE_SECRET_KEY: 'sk_test_teste', APP_ENV: 'production',
    }).enabled,
    false,
  );
});
