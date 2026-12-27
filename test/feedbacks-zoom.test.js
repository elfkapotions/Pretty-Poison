import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tema = readFileSync(new URL('../tema.css', import.meta.url), 'utf8');

// Relato dela (2026-12-26, foto do PC): na seção Feedbacks, o card
// "Comentário no YouTube: ganhou um iPhone 14 Pro Max" aparecia só com o
// texto alternativo e ícone de imagem quebrada. Causa: faltava 1 caractere
// no meio do base64 embutido dessa imagem (59375 em vez de 59376), então o
// JPEG não decodificava. Todas as imagens dos Feedbacks têm que decodificar.
test('todas as imagens embutidas dos Feedbacks decodificam como JPEG', () => {
  const sec = index.slice(index.indexOf('<section id="feedbacks"'), index.indexOf('<div id="zoom"'));
  const imgs = [...sec.matchAll(/<img[^>]+src="data:image\/jpeg;base64,([^"]+)"[^>]*alt="([^"]*)"/g)];
  assert.ok(imgs.length >= 12, `esperava os prints dos Feedbacks, achei ${imgs.length}`);
  for (const [, b64, alt] of imgs) {
    assert.equal(b64.length % 4, 0, `base64 truncado: ${alt}`);
    const raw = Buffer.from(b64, 'base64');
    assert.equal(raw[0], 0xff, `sem início de JPEG: ${alt}`);
    assert.equal(raw[1], 0xd8, `sem início de JPEG: ${alt}`);
    assert.equal(raw[raw.length - 2], 0xff, `sem fim de JPEG: ${alt}`);
    assert.equal(raw[raw.length - 1], 0xd9, `sem fim de JPEG: ${alt}`);
  }
  assert.ok(sec.includes('alt="Comentário no YouTube: ganhou um iPhone 14 Pro Max"'));
});

// Mesmo relato: ao clicar para dar zoom, a imagem ampliada ficava tão grande
// que saía fora da tela (cortada em cima). A imagem do zoom tem que caber
// inteira na largura e na altura, no PC e no celular, com o Fechar visível:
// altura reservando espaço para o botão e min-height/min-width 0 para o item
// flex poder encolher abaixo do tamanho natural da imagem.
test('zoom dos Feedbacks cabe inteiro na tela com Fechar visível', () => {
  for (const fonte of [index, tema]) {
    assert.ok(!fonte.includes('#zoom img{max-width:100%;max-height:80vh'));
    assert.ok(fonte.includes('#zoom{box-sizing:border-box;overflow:hidden;position:fixed;inset:0;'));
    assert.ok(fonte.includes(
      '#zoom img{display:block;width:auto;height:auto;max-width:100%;' +
      'max-height:calc(100vh - 120px);max-height:calc(100dvh - 120px);' +
      'min-width:0;min-height:0;flex:0 1 auto;object-fit:contain;'
    ));
    assert.ok(fonte.includes('#zclose{flex:none}'));
  }
});

// Relato dela (2026-12-26 22:08, foto do PC e confirmação no celular): mesmo
// depois do ajuste de altura, toda imagem alta dos Feedbacks abria com o topo
// escondido atrás do cabeçalho/menu e não dava para ler completamente.
// Causa medida renderizando: a imagem cabia na janela (topo em y=33,5 num
// 1366x768), mas o cabeçalho fixo #ppHead tem z-index 60 e o overlay #zoom
// tinha z-index 30, então o cabeçalho (122px no PC, 58px no celular) cobria
// o começo da imagem. As outras janelas já ficam acima do cabeçalho
// (.smodal/#modal em 200); o zoom tem que ficar acima também.
test('zoom dos Feedbacks abre acima do cabeçalho fixo', () => {
  const zoomZ = Number(index.match(/#zoom\{[^}]*z-index:(\d+)/)[1]);
  const headZ = Number(index.match(/#ppHead\{[^}]*z-index:(\d+)/)[1]);
  assert.ok(zoomZ > headZ, `zoom z-index ${zoomZ} tem que passar do cabeçalho ${headZ}`);
  for (const fonte of [index, tema]) {
    assert.ok(fonte.includes(`padding:16px;z-index:${zoomZ};flex-direction:column;gap:14px}`));
  }
});
