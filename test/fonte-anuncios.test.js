import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const checkout = ler('checkout.html');
const colecao = ler('colecao.html');
const admin = ler('admin.html');

// Pedido dela (2026-12-18): nos anúncios, fonte normal, fina e de fácil
// leitura — sem a fonte bem estilizada. A identidade do site (cabeçalho,
// títulos de seção, frase inicial) continua como ela aprovou.
test('anúncios com fonte normal e fina em todas as telas', () => {
  for (const html of [index, checkout, colecao, admin]) {
    assert.ok(html.includes('Anúncios: fonte normal, fina e de fácil leitura'));
  }
  // Vitrine, combos, sacola, busca e título do Ver detalhes.
  assert.match(index, /\.card \.info h3,html body \.wrap \.combo2 h3,html body #modal \.mh h2#mt\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  assert.match(index, /\.card \.info \.price,[^{]*#cart \.cinfo b,[^{]*\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  assert.match(index, /\.card \.info \.meta,[^{]*\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:300!important\}/);
  // Comprar "Seus áudios": nome, descrição, preço e total sem serifa.
  assert.match(checkout, /\.pp-name,\.obrigada \.nome\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  assert.match(checkout, /\.pp-price,\.pp-total b\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important\}/);
  assert.match(checkout, /\.pp-desc\{font-family:Poppins,system-ui,sans-serif!important;font-weight:300!important\}/);
  // Minha coleção e detalhe.
  assert.match(colecao, /\.lib-info h3,html body dialog\.lib-detail h2#detailTitle\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  // Lista do Admin.
  assert.match(admin, /\.prod-info b,\.edit-banner b\{font-family:Poppins,system-ui,sans-serif;font-style:normal;font-weight:400/);
});

test('identidade do site continua estilizada fora dos anúncios', () => {
  // A serifa dos títulos de seção/cabeçalho não foi removida do tema.
  assert.ok(index.includes('--titulo:"Playfair Display"'));
  assert.ok(index.includes('"Cormorant Garamond"'));
});
