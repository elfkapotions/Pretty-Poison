import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const colecao = ler('colecao.html');

// Pedido dela (2026-12-18): no PC, ao apertar Ver detalhes, a capa fica de
// um lado e os detalhes do outro, com a janelinha Descrição/Comprar igual
// ao celular, bonito e elegante. No celular, nada muda.
function blocoPc(html) {
  const inicio = html.indexOf('<style id="pp-detalhes-pc">');
  assert.ok(inicio >= 0, 'bloco de estilo do detalhes no PC existe');
  return html.slice(inicio, html.indexOf('</style>', inicio));
}

test('Ver detalhes em duas colunas só no PC, celular intacto', () => {
  const css = blocoPc(index);
  // Tudo dentro da media de PC: nenhuma regra para o celular.
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  // Capa de um lado, título/abas/painel/fechar do outro.
  assert.match(css, /#modal \.box\{display:grid!important;grid-template-columns:minmax\(0,1\.04fr\) minmax\(0,\.96fr\);grid-template-areas:"capa cab" "capa abas" "capa painel" "capa fechar"/);
  assert.match(css, /#modal #mcover\{grid-area:capa/);
  assert.match(css, /#modal \.tabs\{grid-area:abas/);
  assert.match(css, /#modal \.panel\{grid-area:painel;min-height:0;overflow-y:auto/);
  assert.match(css, /#modal \.panel\[hidden\]\{display:none!important\}/);
  // A sacola não entra nesse desenho.
  assert.ok(css.includes('.smodal:not(#cart) .box'));
  assert.ok(!/\.smodal \.box\{display:grid/.test(css));
  // Título estilizado rosa e negrito de verdade continuam.
  assert.match(index, /#modal \.mh h2#mt\{font-family:"Cormorant Garamond"[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(index, /#mDesc b,#mDesc strong,[^}]*\{font-weight:700!important\}/);
});

test('detalhe da Minha coleção em duas colunas só no PC', () => {
  const css = blocoPc(colecao);
  assert.match(css, /@media \(min-width:1024px\)\{/);
  assert.ok(!css.includes('max-width:720px'));
  assert.match(css, /\.lib-detail-scroll\{display:grid;grid-template-columns:minmax\(0,1\.02fr\) minmax\(0,\.98fr\);grid-template-areas:"capa titulo" "capa corpo"/);
  assert.match(css, /#detailCover\{grid-area:capa/);
  assert.match(css, /#detailBody\{grid-area:corpo;min-height:0;overflow-y:auto/);
});
