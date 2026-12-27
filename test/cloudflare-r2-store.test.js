import assert from 'node:assert/strict';
import test from 'node:test';
import { R2Store } from '../lib/store.js';

function fakeBucket() {
  const objects = new Map();
  return {
    objects,
    async get(key, options) {
      const entry = objects.get(key);
      if (!entry) return null;
      let bytes = entry.bytes;
      if (options?.range) {
        bytes = bytes.subarray(options.range.offset, options.range.offset + options.range.length);
      }
      return {
        body: new Blob([bytes]).stream(),
        size: entry.bytes.length,
        httpMetadata: { contentType: entry.contentType },
        httpEtag: '"fake"',
        text: async () => Buffer.from(bytes).toString('utf8'),
      };
    },
    async head(key) {
      const entry = objects.get(key);
      return entry
        ? { size: entry.bytes.length, httpMetadata: { contentType: entry.contentType } }
        : null;
    },
    async put(key, body, options) {
      const bytes = typeof body === 'string'
        ? Buffer.from(body)
        : Buffer.from(await new Response(body).arrayBuffer());
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
    },
    async list({ prefix }) {
      return {
        objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
        truncated: false,
      };
    },
    async delete(keys) { for (const key of keys) objects.delete(key); },
  };
}

test('R2Store guarda JSON, lista, baixa com Range e apaga', async () => {
  const store = new R2Store(fakeBucket());
  await store.putJson('catalog.json', { products: [] });
  assert.deepEqual(await store.getJson('catalog.json'), { products: [] });
  await assert.rejects(
    () => store.putJson('catalog.json', {}, { allowOverwrite: false }),
    /blob_already_exists/,
  );
  await store.putFile('products/a/arquivo.mp4', Buffer.from('0123456789'), { contentType: 'video/mp4' });
  assert.deepEqual(await store.listJsonPaths('products/'), ['products/a/arquivo.mp4']);
  const opened = await store.openDownload('products/a/arquivo.mp4', { range: 'bytes=2-5' });
  assert.equal(opened.statusCode, 206);
  assert.equal(opened.contentRange, 'bytes 2-5/10');
  assert.equal(await new Response(opened.stream).text(), '2345');
  const invalid = await store.openDownload('products/a/arquivo.mp4', { range: 'bytes=99-100' });
  assert.equal(invalid.statusCode, 416);
  await store.deleteFiles(['products/a/arquivo.mp4']);
  assert.equal(await store.headFile('products/a/arquivo.mp4'), null);
});
