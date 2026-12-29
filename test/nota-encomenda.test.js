import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryStore } from '../lib/store.js';
import { gerarNotaEncomenda, listarNotasEncomenda, excluirNotaEncomenda } from '../lib/nota-encomenda.js';

const entrada = {
  cliente: 'Maria', contato: 'maria@email.com', combo: 'Temptation',
  detalhes: 'Objetivo: magnetismo', subtotalCents: 5000, cupom: 'musa10',
  descontoCents: 500, pagamento: 'Pix', entrega: '05/01/2027',
};

test('nota de encomenda: número aleatório único, nunca repete', async () => {
  const store = new MemoryStore();
  // Sorteio repete o mesmo número nas 2 primeiras tentativas de propósito.
  const sorteios = [123456, 123456, 123456, 654321];
  const a = await gerarNotaEncomenda({ store, input: entrada, sorteio: () => sorteios.shift() });
  const b = await gerarNotaEncomenda({ store, input: entrada, sorteio: () => sorteios.shift() });
  assert.equal(a.numero, 'PP-123456');
  assert.equal(b.numero, 'PP-654321'); // colidiu, sorteou outro
  assert.equal(a.totalCents, 4500);
  assert.equal(a.cupom, 'MUSA10');
  const lista = await listarNotasEncomenda({ store });
  assert.equal(lista.length, 2);
  assert.deepEqual(lista.map((n) => n.numero).sort(), ['PP-123456', 'PP-654321']);
});

test('nota de encomenda: valida campos obrigatórios e desconto', async () => {
  const store = new MemoryStore();
  await assert.rejects(gerarNotaEncomenda({ store, input: { ...entrada, cliente: '' } }), /invalid_nota_encomenda/);
  await assert.rejects(gerarNotaEncomenda({ store, input: { ...entrada, entrega: '' } }), /invalid_nota_encomenda/);
  await assert.rejects(gerarNotaEncomenda({ store, input: { ...entrada, descontoCents: 99999 } }), /invalid_nota_encomenda/);
});

test('Admin tem gerador de notinha de encomenda com imagem para baixar/enviar', () => {
  const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /data-page="encomendas"/);
  assert.match(admin, /Notinha de encomenda/);
  for (const id of ['notaCliente', 'notaContato', 'notaCombo', 'notaValor', 'notaCupom', 'notaDesconto', 'notaPagamento', 'notaEntrega', 'gerarNota', 'baixarNota', 'enviarNota'])
    assert.match(admin, new RegExp(`id="${id}"`), id);
  assert.match(admin, /action:'nota-encomenda'/);
  assert.match(admin, /action=notas-encomenda/);
  assert.match(admin, /canvas/);
  assert.match(admin, /navigator\.share/);
  assert.match(admin, /número.*nunca repete/i);
});

test('e-mail de compra confirmada leva a notinha fiscal junto da liberação', async () => {
  const { createEmailAdapter } = await import('../lib/email.js');
  let payload;
  const email = createEmailAdapter(
    { BREVO_API_KEY: 'teste', EMAIL_FROM: 'loja@prettypoison.example', PUBLIC_BASE_URL: 'https://prettypoison.vercel.app' },
    async (url, opts) => { payload = JSON.parse(opts.body); return { ok: true, status: 201 }; },
  );
  const order = {
    id: 'pedido-1', language: 'pt', currency: 'BRL', totalCents: 1799, discountCents: 200,
    couponCode: 'MUSA10', paidAt: '2026-12-28T23:45:00-03:00',
    customer: { name: 'Maria', email: 'maria@email.com' },
    items: [{ name: 'Banho de Vênus', priceCents: 1999 }],
    payment: { provider: 'mercado_pago' },
  };
  const r = await email.sendOrderPaid({ order, downloadUrl: 'https://prettypoison.vercel.app/baixar', collectionUrl: 'https://prettypoison.vercel.app/colecao.html' });
  assert.equal(r.sent, true);
  for (const trecho of ['Resumo do pedido', 'Maria', 'maria@email.com', '28/12/2026', '23:45', 'Banho de Vênus', 'MUSA10', 'Pago ✓', 'Pix', 'PRETTYPOISON.VERCEL.APP', 'Baixar meu áudio'])
    assert.match(payload.htmlContent, new RegExp(trecho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), trecho);
  assert.match(payload.htmlContent, /R\$\s?19,99/);
  assert.match(payload.htmlContent, /R\$\s?17,99/);
  assert.match(payload.textContent, /RESUMO DO PEDIDO/);
  assert.match(payload.textContent, /Total: R\$\s?17,99/);
  assert.match(payload.textContent, /https:\/\/prettypoison\.vercel\.app\/baixar/);
});

test('excluir notinha: sai do histórico e o número nunca repete', async () => {
  const store = new MemoryStore();
  const a = await gerarNotaEncomenda({ store, input: entrada, sorteio: () => 111111 });
  await excluirNotaEncomenda({ store, numero: a.numero });
  assert.equal((await listarNotasEncomenda({ store })).length, 0);
  // Mesmo sorteando o número excluído, gera outro: número reservado para sempre.
  const sorteios = [111111, 222222];
  const b = await gerarNotaEncomenda({ store, input: entrada, sorteio: () => sorteios.shift() });
  assert.equal(b.numero, 'PP-222222');
  await assert.rejects(excluirNotaEncomenda({ store, numero: a.numero }), /nota_not_found/);
  await assert.rejects(excluirNotaEncomenda({ store, numero: 'lixo' }), /nota_not_found/);
  const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /Excluir notinha/);
  assert.match(admin, /nota-encomenda-excluir/);
  assert.match(admin, /confirm\('Excluir a notinha/);
});
