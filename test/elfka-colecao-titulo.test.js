import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('Elfka do rodapé no rosa da logo nas telas com rodapé', () => {
  for (const name of ['index.html', 'colecao.html', 'checkout.html']) {
    const html = read(name);
    assert.match(html, /footer \.made-name\{color:#d55c92!important;-webkit-text-fill-color:#d55c92!important;/, name);
    assert.doesNotMatch(html, /footer \.made-name\{color:#8f2652/, name);
  }
});

test('Minha coleção em Playfair itálica igual ao resto', () => {
  const html = read('colecao.html');
  assert.match(html, /\.lib-h1\{font-family:"Playfair Display","Bodoni Moda",Georgia,serif!important;font-style:italic!important;font-weight:500!important\}/);
});

test('título dos detalhes da coleção menor, fino e alinhado à esquerda', () => {
  const html = read('colecao.html');
  assert.match(html, /\.lib-detail h2#detailTitle\{[^}]*font-weight:500!important;font-size:1\.35rem!important/);
  assert.match(html, /\.lib-detail h2#detailTitle\{[^}]*text-align:left!important\}/);
  assert.doesNotMatch(html, /\.lib-detail h2#detailTitle\{[^}]*font-weight:800/);
  assert.match(html, /#detailTitle\{grid-area:titulo;[^}]*font-size:min\(1\.45rem,3\.6dvh\)!important/);
});

test('Descrição e Como ouvir à esquerda, títulos das seções no centro', () => {
  const html = read('colecao.html');
  assert.match(html, /\.lib-sec p\{[^}]*text-align:left;overflow-wrap:anywhere\}/);
  assert.match(html, /\.lib-sec h3\{margin:0 0 6px;text-align:center;/);
  assert.match(html, /dialog\.lib-detail \.lib-sec h3\{text-align:center\}/);
  assert.match(html, /dialog\.lib-detail \.lib-sec p\{text-align:left\}/);
});

test('varredura: sem lilás, títulos uniformes, campos visíveis, alinhamento', () => {
  for (const name of ['index.html', 'checkout.html', 'colecao.html']) {
    const html = read(name);
    assert.doesNotMatch(html, /216,196,255|200,160,235/, name);
  }
  const checkout = read('checkout.html');
  assert.match(checkout, /h1,h2,\.lib-h1\{font-family:"Playfair Display","Bodoni Moda",Georgia,serif!important;font-style:italic!important;font-weight:500!important\}/);
  assert.match(checkout, /background:#fff9fb;border:1\.5px solid rgba\(201,69,127,\.45\);border-radius:999px;min-height:52px/);
  for (const name of ['checkout.html', 'colecao.html']) {
    const html = read(name);
    assert.match(html, /#loginBox input\{[^}]*min-height:52px[^}]*border:1\.5px solid rgba\(201,69,127,\.45\)/, name);
    assert.doesNotMatch(html, /#loginBox input\{min-height:54px/, name);
    assert.doesNotMatch(html, /#loginBox form \.btn\{width:100%;min-height:56px/, name);
  }
  const index = read('index.html');
  assert.match(index, /#modal \.panel h3\{text-align:center\}/);
  assert.match(index, /#modal \.panel p,html body #cart \.panel p\{[^}]*text-align:left;/);
});
