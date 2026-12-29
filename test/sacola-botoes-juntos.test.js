import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const index = ler('index.html');

test('sacola: pagamento e Fechar juntos, tamanhos originais iguais', () => {
  const rodape = index.slice(index.indexOf('class="stack cart-actions"'));
  assert.ok(rodape.indexOf('id="cartCheckout"') < rodape.indexOf('id="cclose"'));
  assert.match(rodape, /class="btn glassbtn block" id="cclose"/); assert.doesNotMatch(index, /fechar-discreto/);
  const bloco = index.slice(index.lastIndexOf('correcao-sacola-botoes-juntos'));
  assert.match(bloco, /\.cart-actions\{[^}]*gap:12px/);
  assert.doesNotMatch(index, /correcao-botoes-mesmo-tamanho/);
  assert.match(bloco, /#cartCheckout\{width:100%;box-shadow:none!important\}/);
  // passos inteiros no miolo que rola, antes do rodapé
  assert.ok(index.indexOf('Seu áudio é liberado automaticamente') < index.indexOf('class="stack cart-actions"'));
  assert.match(bloco, /#cartFull:not\(\[hidden\]\)\{[^}]*overflow-y:auto!important/);
  // pagamento some com a sacola vazia
  assert.match(index, /\$\("#cartCheckout"\)\.hidden = vazio/);
});

test('detalhes e coleção: botões no tamanho original, sem Fechar pequeno', () => {
  assert.match(index, /class="btn glassbtn block" id="fechar"/);
  const colecao = ler('colecao.html');
  assert.doesNotMatch(colecao, /fechar-discreto|correcao-botoes-mesmo-tamanho/);
  assert.match(colecao, /\.lib-detail-foot \.btn\{display:block;width:100%;min-height:52px/);
});

test('vidro só na sacola; Ver detalhes sólido e instruções sem bolha', () => {
  const bloco = index.slice(index.lastIndexOf('correcao-vidro-sacola-detalhes-solido'));
  assert.match(bloco, /#modal \.box\{[^}]*background:#ffe5ec!important[^}]*backdrop-filter:none!important/);
  assert.match(bloco, /#cart \.panel ol,html body #modal \.panel ol\{[^}]*background:transparent!important[^}]*border:0!important/);
  // sacola não é mexida neste bloco (vidro dela fica)
  assert.doesNotMatch(bloco, /#cart \.box\{/);
});
