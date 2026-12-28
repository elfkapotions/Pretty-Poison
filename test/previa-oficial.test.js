import test from 'node:test';import assert from 'node:assert';import fs from 'node:fs';
const idx=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const co=fs.readFileSync(new URL('../checkout.html',import.meta.url),'utf8');
const col=fs.readFileSync(new URL('../colecao.html',import.meta.url),'utf8');
test('prévia aprovada no oficial sem perder integrações',()=>{
 for(const id of ['previa-quebra-de-cores','previa-combos-doc','previa-incluido-quadrados','previa-botoes-padrao','previa-sem-vao-final','previa-telas-padrao','previa-vidro-telas']) assert.ok(idx.includes(id),id);
 assert.ok(idx.includes('#ffe5ec')&&idx.includes('#fff9fb'));
 assert.ok(idx.includes('newsName')&&idx.includes('/api/account')&&idx.includes('/termos.js'));
 assert.ok(idx.includes('Para dúvidas, envio de resultados'));
 assert.ok(idx.includes('São tons sonoros sintonizados'));
 assert.ok(idx.includes('YouTube @potionsbyelfka')&&idx.includes('>Sacola</button>')&&!idx.includes('>Carrinho</button>'));
 assert.ok(idx.includes('"Playfair Display",Georgia,serif!important'));
 assert.ok(idx.includes('backdrop-filter:blur(18px)'));
 for(const s of [co,col]){assert.ok(s.includes('oficial-previa-aprovada'));assert.ok(s.includes('#ffe5ec'));assert.ok(s.includes('min-height:52px'));}
});
