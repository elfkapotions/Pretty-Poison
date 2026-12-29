import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
test('Pix mostra QR Code além do copia e cola', () => {
  assert.match(html, /QR Code Generator for JavaScript/);
  assert.match(html, /const qr = qrcode\(0, 'M'\)/);
  assert.match(html, /qr\.addData\(code\)/);
  assert.match(html, /createSvgTag/);
  assert.match(html, /id="qrImg"/);
  assert.doesNotMatch(html, /api\.qrserver|chart\.googleapis/);
});
