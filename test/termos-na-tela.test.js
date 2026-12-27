import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (n) => readFileSync(new URL(`../${n}`, import.meta.url), 'utf8');
const index = ler('index.html');
const checkout = ler('checkout.html');
const colecao = ler('colecao.html');
const termos = ler('termos.js');

// Relato dela (2026-12-26 22:23): na tela de pagamento, apertar Termos levava
// para a página inicial e ela perdia onde estava. Causa: Comprar e Coleção
// tinham <a href="/?termos=1">, e a janela de Termos só existia na vitrine.
// Agora a janela é única (termos.js), abre por cima da tela atual em todas
// as telas e fechar volta para onde a pessoa estava, sem navegar.
test('Termos abre na própria tela, sem navegar para a inicial', () => {
  for (const pagina of [checkout, colecao]) {
    assert.ok(!pagina.includes('href="/?termos=1"'), 'link de Termos não pode ir para a inicial');
    assert.ok(pagina.includes('data-termos-open'), 'botão de Termos na própria tela');
    assert.ok(pagina.includes('<script src="/termos.js"></script>'));
  }
  assert.ok(index.includes('<script src="/termos.js"></script>'));
  // texto jurídico num lugar só, nos 3 idiomas, sem duplicar nas páginas
  for (const pagina of [index, checkout, colecao]) {
    assert.ok(!pagina.includes('Política de Compra e Disponibilização'));
  }
  for (const trecho of ['Termos e Condições', 'Terms & Conditions', 'Términos y Condiciones',
    'Política de Reembolso e Problemas com a Compra']) {
    assert.ok(termos.includes(trecho), trecho);
  }
  // janela acima do cabeçalho fixo (z-index 60) e das outras janelas (200/210)
  const z = Number(termos.match(/\.tc\{[^}]*z-index:(\d+)/)[1]);
  assert.ok(z > 210, `z-index dos Termos ${z} tem que passar do cabeçalho e do zoom`);
  assert.ok(termos.includes('overflow-y:auto'), 'texto rolável dentro da janela');
  assert.ok(termos.includes('data-termos-open'));
});
