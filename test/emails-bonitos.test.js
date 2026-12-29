import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailAdapter } from '../lib/email.js';
const sent=[];
const email=createEmailAdapter({BREVO_API_KEY:'x',EMAIL_FROM:'loja@exemplo.com',PUBLIC_BASE_URL:'https://prettypoison.vercel.app'}, async(url,opts)=>{sent.push(JSON.parse(opts.body));return{ok:true,status:201};});
const order={id:'o1',customer:{name:'Ana',email:'ana@exemplo.com'},items:[{name:'Banho de Vênus'}],totalCents:1999,discountCents:0,paidAt:'2026-12-29T02:00:00Z',language:'pt',gift:true,giftFrom:'Maria',giftMessage:'Para você brilhar ♡',giftRecipient:{name:'Ana',email:'ana@exemplo.com'},payment:{provider:'mercado-pago',qrCode:'000201pix-exemplo',expiresAt:'2026-12-29T03:00:00Z'}};
test('emails bonitos arredondados esquerda presente especial sem pensou em voce', async()=>{
 await email.sendOrderPaid({order,downloadUrl:'https://prettypoison.vercel.app/x',collectionUrl:'https://prettypoison.vercel.app/colecao.html',audience:'recipient'});
 await email.sendPixCreated({order:{...order,gift:false,giftRecipient:null},checkoutUrl:'https://prettypoison.vercel.app/checkout.html'});
 await email.sendWelcome({account:{name:'Ana',email:'ana@exemplo.com',language:'pt'},collectionUrl:'https://prettypoison.vercel.app/colecao.html'});
 const [gift,pix,welcome]=sent;
 for(const m of sent){assert.match(m.htmlContent,/#ffe5ec/);assert.match(m.htmlContent,/border-radius:36px/);assert.match(m.htmlContent,/text-align:left/);assert.doesNotMatch(m.htmlContent,/pensou em você/);}
 assert.match(gift.htmlContent,/Uma mensagem para você/);assert.match(gift.htmlContent,/te enviou um presente/);assert.match(gift.htmlContent,/border-radius:30px/);assert.doesNotMatch(gift.htmlContent,/Resumo do pedido/);
 assert.match(pix.htmlContent,/cid:qr-pix\.gif/);assert.match(pix.htmlContent,/border-radius:26px/);
 assert.match(welcome.htmlContent,/Bem-vindo\(a\)/);
});
