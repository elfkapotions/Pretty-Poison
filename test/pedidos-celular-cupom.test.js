import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
test('pedidos no celular empilham sem rolagem lateral e mostram cupom', () => {
  assert.match(admin, /#page-orders table\{min-width:0/);
  assert.match(admin, /#page-orders tbody tr\{display:grid/);
  assert.match(admin, /♡ Cupom \$\{esc\(o\.couponCode\)\}/);
  assert.match(admin, /o\.discountCents/);
  assert.match(admin, /Ver notinha/);
  assert.match(admin, /Resumo do pedido/);
  assert.match(admin, /abrirNotinha/);
});
