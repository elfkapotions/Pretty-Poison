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
  // Validação completa acontece antes do upload do arquivo grande.
  const validacao = admin.indexOf("if (!nome) throw new Error('nome_obrigatorio')");
  const upload = admin.indexOf('await uploadPresigned(pathname, file');
  assert.ok(validacao > -1 && upload > validacao);
  for (const trecho of [
    'Falta o nome do áudio',
    'Falta escolher o arquivo do áudio/vídeo',
    'A capa precisa ser JPG, PNG ou WEBP',
    'nada do que você preencheu se perdeu',
    'o que já subiu não sobe outra vez',
    'Salvando…',
    'Produto salvo. ♡',
  ]) assert.ok(admin.includes(trecho), trecho);
  // Reaproveita envio já feito ao tentar salvar de novo.
  assert.ok(admin.includes('enviosProntos.get(chaveEnvio(file))'));
  // Áudio novo já nasce ativo/aparecendo na loja.
  assert.match(admin, /id="active"[^>]*checked/);
});

test('botões Entrar e Salvar ficam no meio e a senha tem olhinho', () => {
  assert.match(admin, /\.btn-meio\{display:flex;justify-content:center/);
  assert.ok(admin.includes('<div class="btn-meio"><button class="btn" id="login">Entrar</button></div>'));
  assert.ok(admin.includes('<div class="btn-meio"><button class="btn" id="save">Salvar</button></div>'));
  assert.ok(admin.includes('id="verSenha"'));
  assert.ok(admin.includes('aria-label="Mostrar senha"'));
  assert.ok(admin.includes("campo.type = mostrar ? 'text' : 'password'"));
  assert.ok(admin.includes("if (e.key === 'Enter')"));
});
