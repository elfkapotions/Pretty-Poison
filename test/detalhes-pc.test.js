import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const colecao = ler('colecao.html');

// Ver detalhes (2026-12-18): versão feita pela própria Pretty
// (TELINHA_CORRIGIDA.html), conferida por ela em prévia e aprovada para a
// loja de teste. Substitui o HTML e as regras #modal antigos; as regras
// nossas anteriores do detalhes no PC (que escondiam o título e
// encolhiam a capa) saíram. O detalhe da Minha coleção segue como estava.
function blocoPc(html) {
  const inicio = html.indexOf('<style id="pp-detalhes-pc">');
  assert.ok(inicio >= 0, 'bloco de estilo do detalhes no PC existe');
  return html.slice(inicio, html.indexOf('</style>', inicio));
}

test('Ver detalhes: versão feita por ela (TELINHA_CORRIGIDA.html), aprovada na prévia', () => {
  // HTML dela: capa + título à esquerda, abas/painéis e rodapé à direita.
  assert.match(index, /<div class="left">\s*<div class="cover" id="mcover"><\/div>\s*<div class="mh"><h2 id="mt">/);
  assert.match(index, /<div class="side">\s*<div class="tabs" role="tablist">/);
  assert.match(index, /<div class="foot">/);
  assert.match(index, /class="acts stack" data-for="d"/);
  assert.match(index, /class="acts stack" data-for="c"/);
  assert.match(index, /id="mCheckout" href="\/checkout\.html">Ir para o pagamento/);
  assert.match(index, /id="fechar" type="button">Fechar/);
  // CSS dela: PC a partir de 900px, duas colunas, capa grande, título
  // embaixo da capa com preço/minutagem, botões na mesma linha.
  assert.match(index, /@media \(min-width:900px\)\{/);
  assert.match(index, /#modal \.box\{display:grid!important;grid-template-columns:minmax\(0,1\.18fr\) minmax\(0,1fr\);column-gap:40px;width:min\(1120px,94vw\)!important;height:var\(--h\)!important/);
  assert.match(index, /#modal #mcover\{width:min\(100%,calc\(\(var\(--h\) - 56px - 150px\)\*16\/9\)\);aspect-ratio:16\/9/);
  assert.match(index, /#modal \.mh \.mprice\{order:1;margin:0\}/);
  assert.match(index, /#modal \.mh #mm\{order:2;margin:0\}/);
  assert.match(index, /#modal \.tabs\{flex:none;margin:0 54px 0 0!important\}/);
  assert.match(index, /#modal \.foot\{flex:none;display:flex;align-items:stretch;gap:12px/);
  assert.match(index, /#modal \.foot #fechar\{flex:0 0 104px\}/);
  // Celular como no arquivo dela.
  assert.match(index, /@media \(max-width:899px\)\{/);
  assert.match(index, /#modal \.left,#modal \.side,#modal \.foot\{display:contents\}/);
  // Regras antigas nossas do detalhes no PC saíram, sem remendo.
  assert.ok(!index.includes('pp-detalhes-pc'));
  assert.ok(!index.includes('grid-template-areas:"capa direita"'));
  assert.ok(!index.includes('calc((94dvh - 330px)*16/9)'));
  // Título rosa estilizado e negrito reconhecido continuam.
  assert.match(index, /#modal \.mh h2#mt\{font-family:"Cormorant Garamond"[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(index, /#mDesc b,#mDesc strong,[^}]*\{font-weight:700!important\}/);
  // Produtos de exemplo removidos a pedido dela (2026-12-23): sem
  // modais placeholder a0-a5 nem CSS morto deles no PC.
  assert.ok(!index.includes('class="smodal" id="a0"'));
  assert.ok(!index.includes('.smodal:not(#cart) .box{display:grid!important'));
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
