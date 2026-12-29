import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const html=fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','admin.html'),'utf8');
const lock=html.slice(html.indexOf('<div id="lock"'),html.indexOf('</form>',html.indexOf('<div id="lock"')));
test('tela de entrar de antes: logo sem bolha, sem coracao estranho, harmonica',()=>{
 assert.ok(lock.includes('alt="Logo Pretty Poison"'));
 assert.ok(lock.includes('<h1>Pretty Poison</h1>'));
 assert.ok(lock.includes('Administração · By Elfka'));
 assert.ok(!lock.includes('♥')&&!lock.includes('♡')&&!lock.includes('✦'));
 assert.ok(!lock.includes('Bem-vinda de volta'));
 assert.ok(!lock.includes('class="deco'));
 assert.ok(lock.includes('id="showPass" aria-label="Mostrar senha"'));
 assert.ok(html.includes('#lock img{width:118px;height:auto'));
});
test('sessao mantida',()=>{
 assert.ok(html.includes('id="lock" class="checking"'));
 assert.ok(html.includes("api('/api/admin/login?action=session'"));
});
