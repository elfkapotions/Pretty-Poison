import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const html=fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','admin.html'),'utf8');
test('tela de entrar antiga com logo e detalhes',()=>{
 assert.ok(html.includes('alt="Logo Pretty Poison"'));
 assert.ok(html.includes('Áudios subliminares · By Elfka'));
 assert.ok(html.includes('Bem-vinda de volta, Elfka'));
 assert.ok(html.includes('Seu cantinho para cuidar da loja ♡'));
 assert.ok(html.includes('class="deco a"'));
 assert.ok(html.includes('id="showPass" aria-label="Mostrar senha"'));
});
test('sessao mantida',()=>{
 assert.ok(html.includes('id="lock" class="checking"'));
 assert.ok(html.includes("api('/api/admin/login?action=session'"));
});
