import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateProductInput } from '../lib/domain.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const config = { maxFileBytes: 250 * 1024 * 1024 };
const file = { pathname: 'products/a.mp3', contentType: 'audio/mpeg', sizeBytes: 10 };

test('nome longo de áudio (até 200 letras) salva; acima disso é recusado', () => {
  const nome = '𓆩♡𓆪 BANHO DE VÊNUS: ' + 'Beleza Venusiana '.repeat(8);
  assert.ok(nome.length > 120 && nome.length <= 200);
  const clean = validateProductInput(
    { name: nome, priceCents: 2000, active: true, file }, config,
  );
  assert.equal(clean.name, nome.trim());
  assert.throws(
    () => validateProductInput(
      { name: 'x'.repeat(201), priceCents: 2000, active: true, file }, config,
    ),
    /invalid_name/,
  );
});

test('admin confere tudo antes de enviar e avisa em português o que faltou', () => {
  assert.ok(admin.includes('Escolhe o arquivo do áudio para publicar, ou usa Salvar como rascunho.'));
  assert.ok(admin.includes('A capa precisa ter até 8 MB.'));
  assert.ok(admin.includes('Áudio publicado na vitrine. ♡'));
  assert.ok(admin.includes("$('#productActive').value==='true'"));
});

test('senha tem mostrar/ocultar e entrar funciona', () => {
  assert.ok(admin.includes('id="showPass"'));
  assert.ok(admin.includes('Mostrar senha'));
  assert.ok(admin.includes("$('#pass').type=e.target.checked?'text':'password'"));
  assert.ok(admin.includes('id="lockBtn">Entrar</button>'));
});
