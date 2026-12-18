import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('linhas rosas de preço/detalhe não existem em nenhuma seção', () => {
  assert.equal(index.includes('<ul class="sec-facts">'), false);
  for (const trecho of [
    '1 arquétipo: R$ 20', '2 arquétipos: R$ 34', 'Lado luz e lado sombra',
    'Rosto ou corpo: R$ 20', 'Rosto e corpo: R$ 35', 'Por parte: R$ 4,50',
    'Afirmações detalhadas por parte', 'Áudio M4A pronto para baixar',
    'Produtos e acessórios de beleza', 'Pedidos com brinde',
    'Técnicas de manifestação',
  ]) assert.equal(index.includes(trecho), false, trecho);
  // Preços dos cards e títulos continuam.
  assert.ok(index.includes('<div class="price">R$ 20</div>'));
  assert.ok(index.includes('>Arquétipos</h2>'));
  assert.ok(index.includes('>Carbon Copy</h2>'));
});

test('dicionário espanhol continua alinhado depois da remoção', () => {
  const lines = index.split('\n');
  const d0 = lines.findIndex((l) => l.startsWith('var D=`'));
  const m0 = lines.findIndex((l) => l.startsWith('var M={}'));
  const e0 = lines.findIndex((l) => l.startsWith('var E=`'));
  const me0 = lines.findIndex((l) => l.startsWith("`.split('\\n'),ME={}"));
  const dvals = [lines[d0].slice('var D=`'.length), ...lines.slice(d0 + 1, m0 - 1)];
  const evals = [lines[e0].slice('var E=`'.length), ...lines.slice(e0 + 1, me0)];
  const ks = [];
  for (const l of dvals) {
    const i = l.lastIndexOf('|');
    if (i > 0 && !ks.includes(l.slice(0, i))) ks.push(l.slice(0, i));
  }
  assert.equal(ks.length, evals.length);
  assert.equal(evals[ks.indexOf('Sacola')], 'Bolsa');
  assert.equal(evals[ks.indexOf('para separar o seu.')], 'para apartar el tuyo.');
});
