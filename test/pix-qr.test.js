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


test('presente tem bolinha limpa e copiar Pix é preto sem sombra', () => {
  assert.match(html, /pp-presente-toggle input\[type=checkbox\]\{-webkit-appearance:none;appearance:none;width:22px;height:22px/);
  assert.match(html, /pp-presente-toggle input\[type=checkbox\]:checked\{border-color:#d35486;background:#d35486\}/);
  assert.match(html, /#pixCard #copy\{background:#262326;color:#fff;border:1\.5px solid #262326;box-shadow:none/);
  assert.match(html, /id="copy">Copiar código Pix<\/button>/);
  assert.match(html, /♡ É um presente para outra pessoa/);
});
