import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
test('cupons e áudios com menuzinho ⋯ elegante, sem botões jogados', () => {
  assert.match(admin, /aria-label="Opções do cupom/);
  assert.match(admin, /aria-label="Opções do áudio"/);
  assert.match(admin, /function ligarMenus/);
  assert.doesNotMatch(admin, /row-actions"><button class="btn light small" data-coupon-toggle/);
  assert.doesNotMatch(admin, /row-actions" style="margin-top:10px"><button class="btn light small" data-edit/);
  for (const a of ['data-coupon-toggle','data-coupon-edit','data-coupon-del','data-edit','data-toggle','data-del'])
    assert.match(admin, new RegExp(a), a);
});

test('menu lateral: tocar fora e arrastar para o lado fecham', () => {
  assert.match(admin, /tocar fora fecha/);
  assert.match(admin, /dx<-45/);
  assert.match(admin, /classList\.remove\('open'\)/);
});

test('notinha no celular rola inteira sem cortar topo nem cobrir botão', () => {
  assert.match(admin, /#nota\{[^}]*max-height:calc\(100dvh - 24px\)/);
  assert.match(admin, /#nota\{[^}]*overflow-y:auto/);
  assert.match(admin, /#nota\{[^}]*margin:auto/);
  assert.match(admin, /button\{box-shadow:none!important\}/);
});
