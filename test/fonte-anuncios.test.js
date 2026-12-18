import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const checkout = ler('checkout.html');
const colecao = ler('colecao.html');
const admin = ler('admin.html');

// Pedido dela (2026-12-18): anúncios no mesmo tipo de fonte da
// Victoria's Secret/PINK — sem serifa normal e fina, categoria/minutagem
// pequena em maiúsculas espaçadas e preço forte embaixo. Fonte gratuita
// parecida (Inter), sem copiar arquivo proprietário da marca. A identidade
// do site (cabeçalho, títulos de seção, frase inicial) continua como ela
// aprovou, e sem linha rosa de promoção.
test('anúncios tipo Victoria\'s Secret em todas as telas', () => {
  for (const html of [index, checkout, colecao, admin]) {
    assert.ok(html.includes("tipo Victoria's Secret/PINK"));
    assert.ok(html.includes('family=Inter:wght@300;400;500;600;700'));
  }
  // Vitrine: nome fino, categoria espaçada acima, minutagem espaçada, preço forte.
  assert.match(index, /\.card \.info h3,html body \.wrap \.combo2 h3,html body #modal \.mh h2#mt\{font-family:Inter,"Helvetica Neue",Helvetica,Arial,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  assert.match(index, /\.card \.info \.catline,html body \.wrap \.card \.info \.meta,[^{]*\{font-family:Inter,[^{]*font-weight:400!important;font-size:\.68rem!important;letter-spacing:\.16em!important;text-transform:uppercase!important\}/);
  assert.match(index, /\.card \.info \.price,[^{]*#cart \.cpreco,[^{]*\{font-family:Inter,[^{]*font-weight:700!important/);
  // Categoria aparece no anúncio, do Admin e dos cards fixos.
  assert.ok(index.includes('class="catline">\'+esc(p.category)+\'</span>'));
  assert.ok(index.includes('class="catline">\'+esc(x.cat)+\'</span>'));
  // Comprar "Seus áudios": nome fino, descrição fina, preço e total fortes.
  assert.match(checkout, /\.pp-name,\.obrigada \.nome\{font-family:Inter,[^{]*font-weight:400!important/);
  assert.match(checkout, /\.pp-desc\{font-family:Inter,[^{]*font-weight:300!important\}/);
  assert.match(checkout, /\.pp-price,\.pp-total b\{font-family:Inter,[^{]*font-weight:700!important/);
  // Minha coleção e detalhe.
  assert.match(colecao, /\.lib-info h3,html body dialog\.lib-detail h2#detailTitle\{font-family:Inter,[^{]*font-weight:400!important/);
  // Lista do Admin.
  assert.match(admin, /\.prod-info b,\.edit-banner b\{font-family:Inter,[^}]*font-weight:400/);
  assert.match(admin, /\.prod-meta\{font-family:Inter,[^}]*letter-spacing:\.16em;text-transform:uppercase\}/);
});

test('identidade do site continua estilizada fora dos anúncios', () => {
  // A serifa dos títulos de seção/cabeçalho não foi removida do tema.
  assert.ok(index.includes('--titulo:"Playfair Display"'));
  assert.ok(index.includes('"Cormorant Garamond"'));
});
