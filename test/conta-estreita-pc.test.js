import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const checkout = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const colecao = readFileSync(new URL('../colecao.html', import.meta.url), 'utf8');

// Pedido dela (2026-12-23): aplicar a versão estreita aprovada na prévia
// somente no PC, tanto para Entrar quanto para Criar conta, bem elegante e
// proporcional. Celular intacto.
test('conta estreita e vertical só no PC, em Comprar e Minha coleção', () => {
  for (const [nome, html] of [['checkout', checkout], ['colecao', colecao]]) {
    assert.ok(html.includes('/* Entrar e criar conta estreitos e proporcionais no PC */'), nome);
    assert.ok(html.includes('@media (min-width:1024px){\n  html body #loginBox{width:min(460px,calc(100vw - 48px));padding:36px 38px 32px;border-radius:36px}'), nome);
    assert.ok(html.includes('html body #loginBox form{display:flex;flex-direction:column;width:100%}'), nome);
    assert.ok(html.includes('html body #loginBox .abas{width:100%;margin:0 0 22px}'), nome);
    assert.ok(html.includes('html body #loginBox input{min-height:54px;padding:14px 18px}'), nome);
    assert.ok(html.includes('html body #loginBox form .btn{width:100%;min-height:56px;margin-top:2px}'), nome);

    // A regra antiga larga/horizontal saiu de vez, sem remendo por cima.
    assert.ok(!html.includes('Criar conta horizontal no PC'), nome);
    assert.ok(!html.includes('#loginBox{width:min(860px,94vw)'), nome);
    assert.ok(!html.includes('#loginBox form{display:grid;grid-template-columns:1fr 1fr'), nome);

    // Celular continua com o cartão/base de antes.
    assert.ok(html.includes('#loginBox{width:min(430px,calc(100% - 32px));max-height:calc(100dvh - 32px);overflow:auto;margin:auto;padding:28px 22px 24px'), nome);
  }
});

test('Entrar e Criar conta mantêm campos, abas, olhinho e esqueceu a senha', () => {
  // Comprar: Nome, E-mail, Senha, Confirmar senha, nesta ordem.
  const ordemCheckout = ['id="regName"', 'id="loginEmail"', 'id="loginPassword"', 'id="confirmPassword"', 'id="forgot"', 'id="loginSubmit"'];
  let pos = -1;
  for (const id of ordemCheckout) {
    const atual = checkout.indexOf(id);
    assert.ok(atual > pos, `checkout fora de ordem: ${id}`);
    pos = atual;
  }
  assert.ok(checkout.includes('id="abaEntrar"'));
  assert.ok(checkout.includes('id="abaCriar"'));

  // Minha coleção: Nome, E-mail, Senha, Confirmar senha, nesta ordem.
  const ordemColecao = ['id="nameLabel"', 'id="email"', 'id="password"', 'id="confirmLabel"', 'id="forgot"', 'id="authSubmit"'];
  pos = -1;
  for (const id of ordemColecao) {
    const atual = colecao.indexOf(id);
    assert.ok(atual > pos, `colecao fora de ordem: ${id}`);
    pos = atual;
  }
  assert.ok(colecao.includes('id="tabLogin"'));
  assert.ok(colecao.includes('id="tabRegister"'));

  // Olhinho continua ligado aos campos de senha nas duas telas.
  for (const html of [checkout, colecao]) {
    assert.ok(html.includes("#loginBox input[type=password]"));
    assert.ok(html.includes('Esqueceu a senha?'));
  }
});
