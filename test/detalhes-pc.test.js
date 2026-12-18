import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const colecao = ler('colecao.html');

// Correção dela (2026-12-18): o desenho anterior do detalhes no PC ficou
// ilegível; ela desenhou o certo — título embaixo da capa, à esquerda, e
// Descrição/Comprar no topo da direita, conteúdo alto e legível embaixo
// das abas. No celular, nada muda.
function blocoPc(html) {
  const inicio = html.indexOf('<style id="pp-detalhes-pc">');
  assert.ok(inicio >= 0, 'bloco de estilo do detalhes no PC existe');
  return html.slice(inicio, html.indexOf('</style>', inicio));
}

test('Ver detalhes no PC: título embaixo da capa, abas no topo da direita', () => {
  const css = blocoPc(index);
  // Tudo dentro da media de PC: nenhuma regra para o celular.
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  // Esquerda: capa em cima, título (cab) embaixo dela, fechar embaixo.
  // Direita: abas no topo e painel alto ocupando o resto da altura.
  assert.match(css, /#modal \.box\{display:grid!important;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\);grid-template-areas:"capa abas" "capa painel" "cab painel" "fechar painel"/);
  assert.match(css, /#modal #mcover\{grid-area:capa/);
  assert.match(css, /#modal \.mh\{grid-area:cab/);
  assert.match(css, /#modal \.tabs\{grid-area:abas/);
  assert.match(css, /#modal \.panel\{grid-area:painel;min-height:0;height:100%;overflow-y:auto/);
  assert.match(css, /#modal \.panel\[hidden\]\{display:none!important\}/);
  // A sacola não entra nesse desenho.
  assert.ok(css.includes('.smodal:not(#cart) .box'));
  assert.ok(!/\.smodal \.box\{display:grid/.test(css));
  // Título estilizado rosa e negrito de verdade continuam.
  assert.match(index, /#modal \.mh h2#mt\{font-family:"Cormorant Garamond"[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(index, /#mDesc b,#mDesc strong,[^}]*\{font-weight:700!important\}/);
});

test('detalhe da Minha coleção no PC: título embaixo da capa, corpo à direita', () => {
  const css = blocoPc(colecao);
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  assert.match(css, /\.lib-detail-scroll\{flex:1;min-height:0;display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\);grid-template-areas:"capa corpo" "titulo corpo"/);
  assert.match(css, /#detailCover\{grid-area:capa/);
  assert.match(css, /#detailBody\{grid-area:corpo;min-height:0;height:100%;overflow-y:auto/);
});
