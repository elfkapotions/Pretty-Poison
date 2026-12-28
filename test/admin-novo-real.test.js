import test from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
const admin=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
test('Admin novo ligado aos dados reais, sem localStorage nem login fraco',()=>{
 assert.ok(!admin.includes('localStorage')); assert.ok(!admin.includes('/api/admin-login'));
 for(const trecho of ['/api/admin/login','action=customers','data-filtro-clientes="novidades"','✉ Recebe novidades','blob-inventory','blob-cleanup','coupon-save',"'grant'",'hide-customer','Esqueceu a senha?']) assert.ok(admin.includes(trecho),trecho);
});
