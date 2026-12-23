import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// Pedido dela (2026-12-23): remover os espaços de produtos vazios de
// exemplo. A vitrine só mostra produto real que ela cadastrar no Admin;
// produto novo aparece somente quando ela adicionar um vídeo/áudio novo.
test('vitrine sem produtos de exemplo; só produto real da API', () => {
  for (const exemplo of [
    '{nome aqui}',
    'Espaço da capa',
    '{descrição do áudio aqui}',
    '{benefício',
    '{instruções de uso aqui}',
    'id="a0"',
    'id="a5"',
    'var P = [',
    'P.forEach',
    'data-open="',
    'data-add="',
  ]) {
    assert.ok(!index.includes(exemplo), `exemplo ainda presente: ${exemplo}`);
  }

  // Grade fixa nasce vazia; cards nascem só de /api/products (Admin).
  assert.ok(index.includes('<div class="grid" id="grid"></div>'));
  assert.ok(index.includes('fetch("/api/products"'));
  assert.ok(index.includes('data-open-ready="'));
  assert.ok(index.includes('data-add-id="'));

  // Contagens das categorias e busca/sacola só enxergam produto real.
  assert.match(index, /function contar\(c\)\{\s*return c === "Todos" \? prontos\.length : prontos\.filter/);
  assert.ok(index.includes('CART = CART.filter(function(id){ return !!READY[id]; });'));
  assert.ok(index.includes('id.indexOf("local-") !== 0'));

  // Categoria sem produto real: mensagem enxuta existente, sem card falso.
  assert.ok(index.includes('Ainda não há áudios nesta categoria. Volte em breve.'));

  // Seções reais preservadas.
  for (const secao of ['Sweet Poison', 'Venomous X', 'Fatal Alchemy', 'Carbon Copy', 'Arquétipos']) {
    assert.ok(index.includes(secao), `seção real removida: ${secao}`);
  }
});
