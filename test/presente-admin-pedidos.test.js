import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createEmailAdapter } from '../lib/email.js';
test('admin pedidos presente como compra com para quem e mensagem na notinha', async()=>{
 const admin=await readFile(new URL('../admin.html',import.meta.url),'utf8');
 assert.match(admin,/Enviou como presente para/);
 assert.match(admin,/Pago · Presente/);
 assert.match(admin,/Mensagem de presente/);
 assert.match(admin,/name:p\.buyerName\|\|c\.name/);
});
test('aviso dona presente com mensagem, notinha só compradora', async()=>{
 const sent=[];const a=createEmailAdapter({BREVO_API_KEY:'x',EMAIL_FROM:'prettypoisoncontact@gmail.com',PUBLIC_BASE_URL:'https://loja.exemplo'},async(u,o)=>{sent.push(JSON.parse(o.body));return{ok:true,status:201}});
 await a.sendOwnerOrderPaid({order:{customer:{name:'Maria',email:'maria@exemplo.com'},gift:true,giftFrom:'Maria',giftRecipient:{name:'Ana',email:'ana@exemplo.com'},giftMessage:'Brilha ♡',items:[{name:'Banho'}],totalCents:1999,paymentMethod:'pix'}});
 assert.match(sent[0].subject,/presente enviado/);
 assert.match(sent[0].textContent,/Enviou como presente para: Ana \(ana@exemplo\.com\)/);
 assert.match(sent[0].textContent,/Mensagem de presente: “Brilha ♡”/);
 assert.match(sent[0].textContent,/notinha com valores vai só para quem comprou/);
});
test('email pix tem QR anexo cid e caixas arredondadas', async()=>{
 const sent=[];const a=createEmailAdapter({BREVO_API_KEY:'x',EMAIL_FROM:'prettypoisoncontact@gmail.com',PUBLIC_BASE_URL:'https://loja.exemplo'},async(u,o)=>{sent.push(JSON.parse(o.body));return{ok:true,status:201}});
 await a.sendPixCreated({order:{customer:{name:'Maria',email:'maria@exemplo.com'},items:[{name:'Banho'}],totalCents:1999,language:'pt',payment:{qrCode:'000201-pix-teste'}},checkoutUrl:'https://loja.exemplo'});
 assert.match(sent[0].htmlContent,/cid:qr-pix\.gif/);
 assert.equal(sent[0].attachment[0].name,'qr-pix.gif');
 assert.ok(sent[0].attachment[0].content.length>100);
 assert.match(sent[0].htmlContent,/border-radius:28px/);
});
