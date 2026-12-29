import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
test('notinha fiscal térmica completa em Pedidos e no histórico da cliente', () => {
  assert.match(admin, /recibo térmico fofo/);
  assert.match(admin, /\.notinha\{[^}]*background:#fffef9/);
  assert.match(admin, /clip-path:polygon/);
  assert.match(admin, /\.notinha \.barcode/);
  assert.match(admin, /Resumo do pedido ♡/);
  for (const campo of ['Cliente','E-mail','Data','Horário','Produto','Subtotal','Cupom','Desconto','Total','Pagamento','Status'])
    assert.match(admin, new RegExp(`<span>${campo}</span>`), campo);
  assert.match(admin, /Não usou/);
  assert.match(admin, /horaBR\(o\.at\)/);
  assert.match(admin, /data-hist-nota/);
  assert.match(admin, /abrirNotinha\(window\._histPedidos/);
  assert.match(admin, /🧾 Ver notinha/);
});
