import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('respiro igual entre Comprar, Adicionar e Fechar', () => {
  const m = index.match(/<style id="correcao-respiro-botoes-detalhes">([\s\S]*?)<\/style>/);
  assert.ok(m, 'bloco presente');
  assert.match(m[1], /#modal \.fw\{margin-top:8px!important\}/);
  assert.match(m[1], /#modal \.acts\{gap:8px!important\}/);
  assert.match(m[1], /box-shadow:none!important/);
});
test('Ver detalhes em vidro igual à sacola', () => {
  const m = index.match(/<style id="correcao-vidro-detalhes-igual-sacola">([\s\S]*?)<\/style>/);
  assert.ok(m); assert.match(m[1], /rgba\(255,249,251,\.6\)/); assert.match(m[1], /backdrop-filter:blur\(18px\)/);
});
