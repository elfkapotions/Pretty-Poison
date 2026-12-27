import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configFromEnv } from '../lib/domain.js';

const page = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('páginas do ZIP original preservam agradecimento e tela de conta', () => {
  const checkout = page('checkout.html');
  assert.match(checkout, /Obrigada pela sua compra!/);
  assert.match(checkout, /Disponível por apenas 48h/);
  assert.match(checkout, /Copiar link desta página/);
  assert.match(checkout, /Voltar para a loja/);
  assert.match(checkout, /Primeiro, sua conta/);
  assert.match(checkout, /Sua coleção particular/);
  assert.match(checkout, /Confirmar senha/);
  const colecao = page('colecao.html');
  assert.match(colecao, /Sua coleção particular/);
  assert.match(colecao, /Confirmar senha/);
  // Ligação mínima com a confirmação de e-mail atual, sem mudar o desenho.
  assert.match(colecao, /action=confirm-email/);
  assert.match(colecao, /action=resend-confirmation/);
});

test('áudios prontos ficam depois das categorias e compra não pede WhatsApp', () => {
  const index = page('index.html');
  assert.ok(index.indexOf('id="cats"') < index.indexOf('id="readyProducts"'));
  const checkout = page('checkout.html');
  assert.doesNotMatch(checkout, /id="whatsapp"|whatsapp\s*:/i);
});

test('prazo do link pós-compra alinhado ao texto da loja: 48h e 2 downloads', () => {
  const config = configFromEnv({});
  assert.equal(config.downloadTtlMs, 48 * 3600_000);
  assert.equal(config.maxDownloads, 2);
});
