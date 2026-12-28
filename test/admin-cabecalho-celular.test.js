import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const html=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
test('cabecalho admin celular nao corta nem sobrepoe titulo',()=>{
  assert.match(html,/Cabeçalho do Admin no celular/);
  assert.match(html,/\.top h1\{font-size:19px!important;white-space:normal/);
  assert.match(html,/\.top>div:first-child\{gap:8px!important;min-width:0;flex:1 1 auto\}/);
  assert.match(html,/\.top #logout\{padding:8px 12px/);
});
