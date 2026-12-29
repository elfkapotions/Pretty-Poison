import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryStore } from '../lib/store.js';
import { gerarNotaEncomenda, listarNotasEncomenda } from '../lib/nota-encomenda.js';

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
