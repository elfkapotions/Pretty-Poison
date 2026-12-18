import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const colecao = ler('colecao.html');

// Correções dela (2026-12-18): no PC, título embaixo da capa à esquerda e
// Descrição/Comprar no topo da direita. Depois ela mostrou, em foto, o
// título escondido atrás da capa: a capa ocupava uma linha da grade que
// encolhia com a altura da janela e a capa (16:9) transbordava por cima
// do título. A coluna esquerda agora é fluxo normal, sem sobreposição, e
// a capa encolhe com a altura da janela para título, minutagem, preço e
// Fechar caberem sempre. No celular, nada muda.
function blocoPc(html) {
  const inicio = html.indexOf('<style id="pp-detalhes-pc">');
  assert.ok(inicio >= 0, 'bloco de estilo do detalhes no PC existe');
  return html.slice(inicio, html.indexOf('</style>', inicio));
}

test('Ver detalhes no PC: título inteiro embaixo da capa, sem sobreposição', () => {
  const css = blocoPc(index);
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  assert.match(css, /#modal \.box\{display:grid!important;grid-template-columns:minmax\(0,\.95fr\) minmax\(0,1\.05fr\);grid-template-areas:"capa direita" "cab direita" "fechar direita";grid-template-rows:auto auto minmax\(0,1fr\)/);
  assert.ok(!css.includes('grid-template-rows:64px minmax(0,1fr) auto auto'));
  assert.ok(!css.includes('"capa abas" "capa painel"'));
  assert.match(css, /#modal #mcover\{grid-area:capa;align-self:start;justify-self:start;width:min\(100%,calc\(\(94dvh - 330px\)\*16\/9\)\);min-width:280px/);
  assert.match(css, /#modal \.mh\{grid-area:cab;align-self:start/);
  assert.match(css, /#modal \.mh h2#mt\{font-size:min\(1\.9rem,4\.2dvh\)!important;line-height:1\.16!important\}/);
  assert.match(css, /#modal \.tabs\{grid-area:direita;align-self:start/);
  assert.match(css, /#modal \.panel\{grid-area:direita;align-self:start;min-height:0;height:calc\(100% - 64px\);margin-top:64px;overflow-y:auto/);
  assert.match(css, /#modal \.panel\[hidden\]\{display:none!important\}/);
  assert.match(css, /#modal \.box>\.stack\{grid-area:fechar;align-self:end/);
  // "Ir para o pagamento" alinhado com o Fechar, na mesma altura.
  assert.match(css, /#modal #pc:not\(\[hidden\]\)\{display:flex;flex-direction:column;padding-bottom:0!important\}/);
  assert.match(css, /#modal #pc \.stack\{margin-top:auto!important/);
  assert.match(css, /\.smodal:not\(#cart\) \.box\{display:grid!important;grid-template-columns:minmax\(0,\.95fr\) minmax\(0,1\.05fr\);grid-template-areas:"capa painel" "cab painel";grid-template-rows:auto minmax\(0,1fr\)/);
  assert.match(css, /\.smodal:not\(#cart\) \.box \.cover\{grid-area:capa;align-self:start;justify-self:start;width:min\(100%,calc\(\(94dvh - 270px\)\*16\/9\)\);min-width:280px/);
  assert.ok(!/\.smodal \.box\{display:grid/.test(css));
  assert.match(index, /#modal \.mh h2#mt\{font-family:"Cormorant Garamond"[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(index, /#mDesc b,#mDesc strong,[^}]*\{font-weight:700!important\}/);
});

test('detalhe da Minha coleção no PC: título embaixo da capa, sem sobreposição', () => {
  const css = blocoPc(colecao);
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  assert.match(css, /\.lib-detail-scroll\{flex:1;min-height:0;display:grid;grid-template-columns:minmax\(0,\.95fr\) minmax\(0,1\.05fr\);grid-template-areas:"capa corpo" "titulo corpo";grid-template-rows:auto minmax\(0,1fr\)/);
  assert.match(css, /#detailCover\{grid-area:capa;align-self:start;justify-self:start;width:min\(100%,calc\(\(94dvh - 330px\)\*16\/9\)\);min-width:280px/);
  assert.match(css, /h2#detailTitle\{grid-area:titulo;align-self:start/);
  assert.match(css, /#detailBody\{grid-area:corpo;min-height:0;height:100%;overflow-y:auto/);
});
