import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const checkout = ler('checkout.html');
const colecao = ler('colecao.html');
const admin = ler('admin.html');

// Correção dela (2026-12-18): a fonte nova normal/fina, no tipo da
// referência Victoria's Secret/PINK, é somente para o título do áudio.
// Minutagem, letrinha de cima, descrição e preço voltam a ser como eram
// antes dessa mudança. Fonte gratuita parecida (Inter) só no título, sem
// copiar arquivo proprietário da marca. A identidade do site (cabeçalho,
// títulos de seção, frase inicial) continua como ela aprovou.
test('fonte nova somente no título; resto do anúncio como antes', () => {
  for (const html of [index, checkout, colecao, admin]) {
    assert.ok(html.includes('somente no título do áudio'));
    assert.ok(html.includes('family=Inter:wght@300;400;500;600;700'));
  }
  // Título do áudio na fonte nova: vitrine, sacola e busca (combos não: letra original, pedido dela 2026-12-21).
  assert.match(index, /\.card \.info h3\{font-family:Inter,"Helvetica Neue",Helvetica,Arial,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  assert.ok(!index.includes('.card .info h3,html body .wrap .combo2 h3{font-family:Inter'));
  // Títulos dos combos como eram: Playfair Display itálica peso 800 com degradê rosa.
  assert.match(index, /html body \.wrap \.combo2 h3\{font-family:"Playfair Display",Georgia,serif!important;font-style:italic!important;font-weight:800!important[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)/);
  // Ver detalhes: título volta à fonte estilizada rosa de antes (pedido dela, 2026-12-18).
  assert.match(index, /#modal \.mh h2#mt\{font-family:"Cormorant Garamond","Playfair Display",Georgia,serif!important;font-style:italic!important;font-weight:600!important;font-size:1\.75rem!important[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(index, /#cart \.cinfo b,html body #ppHead \.pp-rt b\{font-family:Inter,[^{]*font-weight:400!important/);
  // Minutagem, descrição e letrinhas como antes (Poppins fina, sem maiúsculas espaçadas).
  assert.match(index, /\.card \.info \.meta,[^{]*\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:300!important\}/);
  assert.ok(!index.includes('catline'));
  assert.ok(!index.includes('letter-spacing:.16em!important;text-transform:uppercase'));
  // Preço como antes, sem o negrito forte da rodada anterior.
  assert.match(index, /\.card \.info \.price,[^{]*#cart \.cpreco,[^{]*\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important/);
  // Comprar "Seus áudios": nome na fonte nova; descrição, preço e total como antes.
  assert.match(checkout, /\.pp-name,\.obrigada \.nome\{font-family:Inter,[^{]*font-weight:400!important/);
  assert.match(checkout, /\.pp-desc\{font-family:Poppins,system-ui,sans-serif!important;font-weight:300!important\}/);
  assert.match(checkout, /\.pp-price,\.pp-total b\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important\}/);
  // Minha coleção: título da lista na fonte nova; detalhe volta à estilizada rosa de antes.
  assert.match(colecao, /\.lib-info h3\{font-family:Inter,[^{]*font-weight:400!important/);
  assert.match(colecao, /dialog\.lib-detail h2#detailTitle\{font-family:"Playfair Display",Georgia,serif!important;font-style:italic!important;font-weight:800!important;font-size:1\.9rem!important[^}]*background:linear-gradient\(180deg,#e56a9f,#b43f78\)!important/);
  assert.match(colecao, /\.lib-info small,html body dialog\.lib-detail #detailBody\{font-family:Poppins,system-ui,sans-serif!important;font-style:normal!important;font-weight:300!important\}/);
  // Lista do Admin: nome na fonte nova, meta como antes.
  assert.match(admin, /\.prod-info b,\.edit-banner b\{font-family:Inter,[^}]*font-weight:400/);
  assert.match(admin, /\.prod-meta\{font-family:Poppins,system-ui,sans-serif;font-weight:300\}/);
});

test('negrito da formatação rica aparece de verdade nos detalhes', () => {
  // Causa: descrição em peso 300 fazia o <b> virar só 400, quase invisível.
  assert.match(index, /#mDesc b,#mDesc strong,#mBenefits b,#mBenefits strong,#mUsage b,#mUsage strong\{font-weight:700!important\}/);
  assert.match(index, /#mDesc i,#mDesc em,[^}]*\{font-style:italic!important\}/);
  assert.match(colecao, /#detailBody b,#detailBody strong\{font-weight:700!important\}/);
  assert.match(colecao, /#detailBody i,#detailBody em\{font-style:italic!important\}/);
});

test('identidade do site continua estilizada fora dos anúncios', () => {
  // A serifa dos títulos de seção/cabeçalho não foi removida do tema.
  assert.ok(index.includes('--titulo:"Playfair Display"'));
  assert.ok(index.includes('"Cormorant Garamond"'));
});
