import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  accountPath, applyProviderStatus, createCheckout, listCustomerCollection, publicOrder,
} from '../lib/domain.js';
import { createEmailAdapter } from '../lib/email.js';
import { MemoryStore } from '../lib/store.js';

const checkoutHtml = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const config = { tokenSecret: 'x'.repeat(40), seedTestProduct: false, pixExpirationMinutes: 30 };
const payment = { createPixOrder: async () => ({ providerOrderId: 'mp1', qrCode: 'pix-code', status: 'pending' }) };

async function loja() {
  const store = new MemoryStore();
  await store.putJson('system/catalog.json', { version: 1, products: [{
    id: 'banho', kind: 'ready', name: 'Banho de Vênus', priceCents: 1999, active: true,
    file: { pathname: 'products/banho.mp4', contentType: 'video/mp4', sizeBytes: 10 },
  }] });
  await store.putJson(accountPath('ana@exemplo.com'), { id: 'cus_ana', name: 'Ana Linda', email: 'ana@exemplo.com', emailVerifiedAt: new Date().toISOString() });
  return store;
}

const gift = {
  recipientName: 'Ana Linda', recipientEmail: 'ana@exemplo.com',
  fromName: 'Maria Clara', message: 'Para você brilhar ♡',
};

test('compra-presente: quem paga é a compradora, áudio é da presenteada', async () => {
  const store = await loja();
  const { order } = await createCheckout({
    store, payment, config,
    customer: { name: 'Maria Clara', email: 'maria@exemplo.com' },
    itemIds: ['banho'], gift, language: 'pt',
  });
  assert.equal(order.customer.email, 'maria@exemplo.com');
  assert.equal(order.gift, true);
  assert.equal(order.giftFrom, 'Maria Clara');
  assert.deepEqual(order.giftRecipient, { name: 'Ana Linda', email: 'ana@exemplo.com' });
  assert.equal(order.giftMessage, 'Para você brilhar ♡');
  assert.equal(publicOrder(order).gift.recipientEmail, 'ana@exemplo.com');

  await applyProviderStatus({ store, orderId: order.id, providerStatus: 'processed', providerStatusDetail: 'accredited' });
  const contaAna = { id: 'cus_ana', name: 'Ana Linda', email: 'ana@exemplo.com', emailVerifiedAt: new Date().toISOString() };
  const contaMaria = { id: 'cus_maria', name: 'Maria Clara', email: 'maria@exemplo.com', emailVerifiedAt: new Date().toISOString() };
  await store.putJson(accountPath(contaAna.email), contaAna);
  const colecaoAna = await listCustomerCollection({ store, account: contaAna });
  assert.equal(colecaoAna.length, 1);
  assert.equal(colecaoAna[0].productId, 'banho');
  const colecaoMaria = await listCustomerCollection({ store, account: contaMaria });
  assert.equal(colecaoMaria.length, 0);
});

test('presente inválido não cria pedido', async () => {
  const store = await loja();
  const base = { store, payment, config, customer: { name: 'Maria', email: 'maria@exemplo.com' }, itemIds: ['banho'] };
  await assert.rejects(createCheckout({ ...base, gift: { ...gift, recipientEmail: 'maria@exemplo.com' } }), /gift_same_email/);
  await assert.rejects(createCheckout({ ...base, gift: { ...gift, recipientEmail: 'errado' } }), /invalid_gift_recipient_email/);
  await assert.rejects(createCheckout({ ...base, gift: { ...gift, recipientName: 'A' } }), /invalid_gift_recipient_name/);
  await assert.rejects(createCheckout({ ...base, gift: { ...gift, message: 'x'.repeat(301) } }), /invalid_gift_message/);
  await assert.rejects(createCheckout({ ...base, gift: { ...gift, recipientEmail: 'semconta@exemplo.com' } }), /gift_recipient_no_account/);
});

test('compra normal continua sem presente', async () => {
  const store = await loja();
  const { order } = await createCheckout({
    store, payment, config,
    customer: { name: 'Maria Clara', email: 'maria@exemplo.com' }, itemIds: ['banho'],
  });
  assert.equal(order.gift, undefined);
  assert.equal(publicOrder(order).gift, null);
});

test('e-mails do presente: presenteada recebe liberação sem notinha, compradora confirmação com notinha', async () => {
  const store = await loja();
  const { order } = await createCheckout({
    store, payment, config,
    customer: { name: 'Maria Clara', email: 'maria@exemplo.com' },
    itemIds: ['banho'], gift, language: 'pt',
  });
  order.status = 'paid'; order.paidAt = new Date().toISOString();
  const enviados = [];
  const email = createEmailAdapter(
    { BREVO_API_KEY: 'chave-teste', EMAIL_FROM: 'loja@exemplo.com', PUBLIC_BASE_URL: 'https://prettypoison.vercel.app' },
    async (url, options) => { enviados.push(JSON.parse(options.body)); return { ok: true, status: 201 }; },
  );
  await email.sendOrderPaid({ order, audience: 'recipient', downloadUrl: 'https://prettypoison.vercel.app/checkout.html?order=x', collectionUrl: 'https://prettypoison.vercel.app/colecao.html' });
  await email.sendOrderPaid({ order, audience: 'buyer', downloadUrl: 'https://prettypoison.vercel.app/checkout.html?order=x', collectionUrl: 'https://prettypoison.vercel.app/colecao.html' });
  assert.equal(enviados[0].to[0].email, 'ana@exemplo.com');
  assert.match(enviados[0].subject, /presente de Maria Clara/);
  assert.match(enviados[0].htmlContent, /Para você brilhar/);
  assert.match(enviados[0].htmlContent, /Uma mensagem para você/);
  assert.doesNotMatch(enviados[0].htmlContent, /pensou em você/);
  assert.doesNotMatch(enviados[0].htmlContent, /Resumo do pedido|Presenteado por|R\$/);
  assert.doesNotMatch(enviados[0].textContent, /Resumo do pedido|R\$/);
  assert.match(enviados[0].htmlContent, /Ana Linda/);
  assert.match(enviados[0].htmlContent, /Baixar meu áudio/);
  assert.equal(enviados[1].to[0].email, 'maria@exemplo.com');
  assert.match(enviados[1].subject, /Presente enviado/);
  assert.match(enviados[1].htmlContent, /ana@exemplo\.com/);
  assert.match(enviados[1].htmlContent, /Resumo do pedido/);
  assert.match(enviados[1].htmlContent, /Presente para/);
  assert.doesNotMatch(enviados[1].htmlContent, /Baixar meu áudio/);
  // Audio liberado e so de quem recebe; quem envia ve "Audio do presente".
  assert.match(enviados[0].htmlContent, /Seu áudio liberado/);
  assert.doesNotMatch(enviados[1].htmlContent, /Seu áudio liberado/);
  assert.doesNotMatch(enviados[1].textContent, /Seu áudio liberado/);
  assert.match(enviados[1].htmlContent, /Áudio do presente/);
  assert.match(enviados[1].textContent, /Áudio do presente/);
  // Quem recebe ve capa, nome do audio e botao da colecao; quem envia, nao.
  assert.match(enviados[0].htmlContent, /\/capa\/banho\.png/);
  assert.match(enviados[0].htmlContent, /Banho de Vênus/);
  assert.match(enviados[0].htmlContent, /Abrir minha coleção/);
  assert.match(enviados[0].textContent, /Abrir minha coleção: https:\/\/prettypoison\.vercel\.app\/colecao\.html/);
  assert.doesNotMatch(enviados[1].htmlContent, /\/capa\/banho\.png|Abrir minha coleção/);
  // Botoes de quem recebe juntinhos, um embaixo do outro: Baixar e logo
  // abaixo Abrir minha colecao, sem texto entre eles.
  const botoes = enviados[0].htmlContent.match(/Baixar meu áudio[\s\S]*?Abrir minha coleção/);
  assert.ok(botoes, 'Baixar antes de Abrir minha coleção');
  assert.doesNotMatch(botoes[0], /<p style=/);
  assert.match(botoes[0], /margin:12px auto 0/);
  // Mesmo tamanho: os dois com a mesma largura fixa (encolhe no celular).
  const larguras = enviados[0].htmlContent.match(/width:100%;max-width:300px;margin:(?:26|12)px auto 0/g);
  assert.equal(larguras?.length, 2, 'Baixar e Coleção com a mesma largura');
});

test('tela própria de presentear nos 3 idiomas, sem presentear na sacola', () => {
  assert.match(checkoutHtml, /É um presente para outra pessoa/);
  assert.match(checkoutHtml, /giftRecipientEmail/);
  assert.match(checkoutHtml, /It's a gift for someone else/);
  assert.match(checkoutHtml, /Es un regalo para otra persona/);
  assert.match(indexHtml, /Presentear alguém/);
  assert.match(indexHtml, /Gift it to someone/);
  assert.match(indexHtml, /Regalar a alguien/);
  assert.match(indexHtml, /gift=1/);
  assert.match(indexHtml, /Enviar presente/);
  assert.match(indexHtml, /Send a gift/);
  assert.match(indexHtml, /Enviar un regalo/);
  assert.match(indexHtml, /menuGift/);
  // Menu abre a tela própria de presentear; sacola não tem Presentear alguém.
  assert.match(indexHtml, /href="\/checkout\.html\?gift=1" id="menuGift"/);
  assert.doesNotMatch(indexHtml, /cartGift/);
  // Tela de presentear: escolher áudio, para quem, sem sombra, botões iguais.
  assert.match(checkoutHtml, /pp-presente-screen/);
  // Título igual ao resto do site: itálico elegante, sem coração grande.
  assert.doesNotMatch(checkoutHtml, /Enviar presente ♡/);
  assert.match(checkoutHtml, /body\.pp-presente-screen \.lib-h1\{font-family:"Playfair Display"[^}]*font-style:italic!important/);
  assert.match(checkoutHtml, /Escolha o áudio/);
  // Abre no topo (escolha do áudio), sem pular para o código do cupom.
  assert.match(checkoutHtml, /scrollRestoration = 'manual'/);
  assert.match(checkoutHtml, /ppPresenteTopo/);
  // Texto: mensagem de presente (não notinha de presente), pt/en/es.
  assert.match(checkoutHtml, /mensagem de presente/);
  assert.doesNotMatch(checkoutHtml, /notinha de presente/);
  assert.match(checkoutHtml, /gift message/);
  assert.match(checkoutHtml, /mensaje de regalo/);
  assert.match(checkoutHtml, /Para quem é o presente/);
  assert.match(checkoutHtml, /Choose the audio/);
  assert.match(checkoutHtml, /Elige el audio/);
  assert.match(checkoutHtml, /GIFT_SCREEN \? all/);
  // Sacola vazia: botão Escolher áudios visível (preto), 52px, sem sombra.
  assert.match(checkoutHtml, /precisa ter conta no site com esse e-mail/);
  assert.match(checkoutHtml, /need an account on the site with that email/);
  assert.match(checkoutHtml, /necesita tener una cuenta en el sitio con ese correo/);
  assert.match(checkoutHtml, /pp-escolher/);
  assert.match(checkoutHtml, /btn block pp-escolher/);
  assert.doesNotMatch(checkoutHtml, /btn glassbtn block';\s*\n\s*voltar\.href/);
  // Profissional: 3 passos numerados, hierarquia e dados claros.
  assert.match(checkoutHtml, /Presente profissional: hierarquia/);
  assert.match(checkoutHtml, /Seus dados e pagamento/);
  assert.match(checkoutHtml, /Your details and payment/);
  assert.match(checkoutHtml, /Tus datos y pago/);
  assert.match(checkoutHtml, /insertBefore\(giftFields, firstBuyerLabel\)/);
});

test('presente pago: quem pagou ve presente enviado e nao baixa; presenteada baixa', async () => {
  const { createDownloadLinks, orderAccessToken } = await import('../lib/domain.js');
  const store = await loja();
  const cfg = { ...config, maxDownloads: 2, downloadTtlMs: 48 * 3600_000 };
  const { order, accessToken } = await createCheckout({
    store, payment, config: cfg,
    customer: { name: 'Maria Clara', email: 'maria@exemplo.com' },
    itemIds: ['banho'], gift, language: 'pt',
  });
  await applyProviderStatus({ store, orderId: order.id, providerStatus: 'processed', providerStatusDetail: 'accredited' });
  // Token de quem pagou: sem download.
  await assert.rejects(
    createDownloadLinks({ store, config: cfg, orderId: order.id, accessToken }),
    /gift_download_recipient_only/,
  );
  // Token da presenteada (link do e-mail dela): baixa.
  const recipientToken = orderAccessToken(order.id, cfg, Date.now(), { giftRecipient: true });
  const links = await createDownloadLinks({ store, config: cfg, orderId: order.id, accessToken: recipientToken });
  assert.equal(links.length, 1);
  // Tela: presente pago sem presente=recebido mostra Presente enviado, sem baixar.
  assert.match(checkoutHtml, /function showGiftSent\(order\)/);
  assert.match(checkoutHtml, /order\.gift && params\.get\('presente'\) !== 'recebido'\) showGiftSent\(order\)/);
  assert.match(checkoutHtml, /Presente enviado!/);
  assert.match(checkoutHtml, /Gift sent!/);
  assert.match(checkoutHtml, /¡Regalo enviado!/);
  assert.match(checkoutHtml, /Você recebeu um presente!/);
});
