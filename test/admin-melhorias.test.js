import test from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
const admin=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
test('melhorias visuais do Admin: nome curto, capa, Sair em bolha, menu da cliente e rodapé 2027',()=>{
 for(const trecho of ['nome-curto','text-overflow:ellipsis','recent-cover','action=cover&productId=','cliente-menu-btn','data-cliente-menu','cliente-menu-opcoes','Pretty Poison © 2027','admin-footer']) assert.ok(admin.includes(trecho),trecho);
 assert.ok(!admin.includes('Pretty Poison © 2026'));
 assert.ok(!admin.includes('#logout{position:fixed'));
});
