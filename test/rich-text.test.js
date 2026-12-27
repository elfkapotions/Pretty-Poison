import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRichText, normalizeBenefits } from '../lib/domain.js';

test('mantém negrito, itálico e grifado combinados', () => {
  assert.equal(
    sanitizeRichText('<p><b><i><mark>Fórmula</mark></i></b> exclusiva</p>'),
    '<p><b><i><mark>Fórmula</mark></i></b> exclusiva</p>',
  );
});

test('remove script, atributos e tags não permitidas', () => {
  assert.equal(
    sanitizeRichText('<script>alert(1)</script><b onclick="x()">oi</b><a href="https://x">link</a>'),
    'alert(1)<b>oi</b>link',
  );
});

test('texto puro antigo continua igual', () => {
  assert.equal(sanitizeRichText('Ouça com fones.\nTodos os dias.'), 'Ouça com fones.\nTodos os dias.');
  assert.deepEqual(normalizeBenefits('- Um\n• Dois'), ['Um', 'Dois']);
  assert.deepEqual(normalizeBenefits(['<mark>Três</mark>']), ['<mark>Três</mark>']);
});
