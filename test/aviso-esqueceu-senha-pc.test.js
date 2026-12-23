import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const checkout = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const colecao = readFileSync(new URL('../colecao.html', import.meta.url), 'utf8');

// Pedido dela (2026-12-23): no PC, o aviso de "Esqueceu a senha?" aparecia
// muito embaixo e a pessoa ficava perdida sem rolar a tela. O aviso precisa
// ficar visível logo abaixo das abas e acima dos campos, sem rolar.
test('aviso de recuperação visível no PC em Comprar e Minha coleção', () => {
  for (const [nome, html, erroId] of [
    ['checkout', checkout, 'loginError'],
    ['colecao', colecao, 'error'],
  ]) {
    // Só no PC: formulário em coluna e avisos ordenados para o topo do cartão.
    assert.ok(html.includes('/* Aviso de recuperação visível sem rolar: abaixo das abas e acima dos campos */'), nome);
    assert.ok(html.includes('html body #loginBox form{display:flex;flex-direction:column;width:100%}'), nome);
    assert.ok(html.includes('html body #loginBox .aviso-email{order:-2;margin:0 0 16px;padding:14px 16px;border-radius:20px}'), nome);
    assert.ok(html.includes(`html body #loginBox #${erroId}{order:-1;min-height:0;margin:0;text-align:center}`), nome);
    assert.ok(html.includes(`html body #loginBox #${erroId}:not(:empty){margin:0 0 16px;`), nome);

    // O aviso antigo no rodapé não manda mais no PC.
    assert.ok(!html.includes('html body #loginBox .aviso-email{margin-top:14px}'), nome);

    // Fluxo: preencher e-mail, link enviado e erro passam pelo mesmo aviso,
    // limpando a mensagem anterior e trazendo o cartão para o topo no PC.
    assert.ok(html.includes('function mostrarAvisoConta(mensagem, { erro = false, foco = null } = {})'), nome);
    assert.ok(html.includes("window.matchMedia('(min-width:1024px)').matches"), nome);
    assert.ok(html.includes("$('loginBox').scrollTo({ top: 0, behavior: 'smooth' })"), nome);
    assert.ok(html.includes("mostrarAvisoConta(t('Primeiro coloque o seu e-mail e depois toque em “Esqueceu a senha?” de novo.')"), nome);
    assert.ok(html.includes("mostrarAvisoConta(t('E-mail enviado ♡ Se este e-mail tiver uma conta, enviamos o link para trocar a senha."), nome);
    assert.ok(html.includes("mostrarAvisoConta(t('Não consegui enviar agora. Tente de novo em alguns minutos.'), { erro: true })"), nome);

    // Trocar de aba limpa o aviso, sem mensagem duplicada ou buraco.
    assert.ok(html.includes("$('avisoEmail').hidden = true;"), nome);
    assert.ok(html.includes("$('avisoEmail').textContent = '';"), nome);

    // Acessibilidade: aviso e erro recebem foco no PC.
    assert.ok(html.includes('id="avisoEmail" role="status" tabindex="-1" hidden'), nome);
    assert.ok(html.includes(`id="${erroId}" role="alert" tabindex="-1"`), nome);

    // Idiomas acompanham a frase nova, sem "campo acima/abaixo".
    assert.ok(html.includes('First type your email, then tap “Forgot your password?” again.'), nome);
    assert.ok(html.includes('Primero escribe tu correo y luego toca “¿Olvidaste tu contraseña?” de nuevo.'), nome);

    // Celular intacto: cartão/base de antes e aviso na posição original do DOM.
    assert.ok(html.includes('#loginBox{width:min(430px,calc(100% - 32px));max-height:calc(100dvh - 32px);overflow:auto;margin:auto;padding:28px 22px 24px'), nome);
    assert.ok(html.indexOf('id="forgot"') < html.indexOf('id="avisoEmail"'), nome);
  }
});
