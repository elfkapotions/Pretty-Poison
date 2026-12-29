import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const index = ler('index.html');

test('nenhum botão com sombra em nenhuma tela', () => {
  for (const f of ['index.html', 'checkout.html', 'colecao.html', 'admin.html']) {
    const html = ler(f);
    const bloco = html.slice(html.lastIndexOf('correcao-sacola-botoes-sem-sombra'));
    assert.match(bloco, /html body button[^{]*\{[^}]*box-shadow:none!important/, f);
    assert.match(bloco, /button:hover[^{]*\{[^}]*box-shadow:none!important/, f);
  }
});

test('sacola: botão de pagamento depois dos passos, sem sticky sobre o texto', () => {
  const bloco = index.slice(index.lastIndexOf('correcao-sacola-botoes-sem-sombra'));
  assert.match(bloco, /#cart #cartFull \.panel \.stack\{\s*position:static!important/);
  assert.match(bloco, /background:none!important/);
  // ordem no HTML: os 4 passos vêm antes do botão
  const ol = index.indexOf('Aguarde a confirmação nessa página');
  const btn = index.indexOf('id="cartCheckout"');
  assert.ok(ol > 0 && btn > ol);
  // miolo rola inteiro no celular, Fechar fora da rolagem
  assert.match(bloco, /#cartFull:not\(\[hidden\]\)\{[^}]*overflow-y:auto!important/);
});
