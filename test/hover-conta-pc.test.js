import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const colecao = readFileSync(new URL('../colecao.html', import.meta.url), 'utf8');

// Pedido dela (2026-12-23): no PC, ao passar o cursor em Entrar/Minha conta
// o painel aparecia, mas sumia no mesmo segundo ao tirar o cursor, sem dar
// tempo de deslizar até o botão de verdade. Precisa de tolerância/sistema
// inteligente, sem mudar o celular.
test('hover da conta no PC tem ponte, tolerância e cancelamento ao voltar', () => {
  // A regra solta de hover instantâneo saiu: ela abria só enquanto o cursor
  // estava no botão e o espaço de 14px até o painel quebrava a passagem.
  assert.ok(!index.includes('#ppAcct:hover #ppAcctPanel{display:block!important}'));

  // Ponte invisível cobrindo o espaço entre botão e painel, só PC/mouse fino.
  assert.ok(index.includes('@media (min-width:1024px) and (hover:hover) and (pointer:fine){'));
  assert.ok(index.includes('#ppHead .pp-acct-panel::before{content:"";position:absolute;left:0;right:0;top:-15px;height:15px}'));

  // Mecanismo único no script da conta: entrar cancela o fechamento e abre;
  // sair de tudo agenda fechar só depois de 550ms.
  assert.ok(index.includes('var mqHover=window.matchMedia("(min-width:1024px) and (hover:hover) and (pointer:fine)")'));
  assert.ok(index.includes('wrap.addEventListener("pointerenter"'));
  assert.ok(index.includes('dentroHover=true;cancelarFechamento();'));
  assert.ok(index.includes('if(!bloquearHover)abrir();'));
  assert.ok(index.includes('wrap.addEventListener("pointerleave"'));
  assert.ok(index.includes('dentroHover=false;bloquearHover=false;agendarFechamento();'));
  assert.ok(index.includes('timerFechar=setTimeout(function(){timerFechar=null;fechar()},550)'));
  assert.ok(index.includes('function cancelarFechamento(){if(timerFechar){clearTimeout(timerFechar);timerFechar=null}}'));

  // Dentro do painel continua aberto; foco dentro também segura, e sair do
  // foco agenda o mesmo fechamento tolerante.
  assert.ok(index.includes('if(wrap&&wrap.contains(document.activeElement))return;'));
  assert.ok(index.includes('wrap.addEventListener("focusin"'));
  assert.ok(index.includes('panel.contains(document.activeElement)||btn.matches(":focus-visible")'));
  assert.ok(index.includes('wrap.addEventListener("focusout"'));

  // Clique continua como alternativa: abre fixo, clica de novo fecha sem o
  // hover reabrir enquanto o cursor continua em cima. Esc e clique fora
  // fecham; Esc não reabre pelo foco devolvido ao botão.
  assert.ok(index.includes('if(aberto()){bloquearHover=dentroHover;fechar()}'));
  assert.ok(index.includes('else{bloquearHover=false;abrir();fixadoClique=true}'));
  assert.ok(index.includes('if(!aberto()||fixadoClique||dentroHover)return;'));
  assert.ok(index.includes('document.addEventListener("click",function(){bloquearHover=dentroHover;fechar()});'));
  assert.ok(index.includes('if(e.key==="Escape"&&aberto()){bloquearHover=true;fechar(true)}'));

  // Toque não entra no hover e o painel do celular continua como era.
  assert.ok(index.includes('if(!mqHover.matches||e.pointerType==="touch")return;'));
  assert.ok(index.includes('@media (max-width:720px){\n  #ppHead .pp-acct{position:static}'));
  assert.ok(index.includes('#ppHead .pp-acct-panel{position:fixed;top:calc(var(--pp-r1) + env(safe-area-inset-top,0px) + 8px);left:12px;right:12px;width:auto}'));

  // Botões internos do painel continuam os mesmos, logada e deslogada.
  for (const trecho of [
    'href="/colecao.html?mode=login">Entrar</a>',
    'href="/colecao.html?mode=register">Criar conta</a>',
    'href="/colecao.html"',
    'id="acctSenha"',
    'id="acctSair"',
  ]) assert.ok(index.includes(trecho), trecho);
});

test('idioma do cabeçalho usa a mesma tolerância confortável', () => {
  // Mesmo mecanismo de hover no cabeçalho: 200ms era pouco para deslizar.
  assert.ok(index.includes('function later(){clearTimeout(t);t=setTimeout(hide,550)}'));
  assert.ok(!index.includes('t=setTimeout(hide,200)'));
  // A ponte do menu de idiomas (padding-top) continua existindo.
  assert.ok(index.includes("#langmenu{position:fixed;z-index:9999;padding-top:8px;display:none}"));
});

test('Minha coleção continua por clique, sem hover novo', () => {
  // O menu da conta na coleção já abre por clique e fica aberto até clique
  // fora/Esc; não ganha hover nem perde o foco no Sair.
  assert.ok(colecao.includes("$('acctBtn').addEventListener('click'"));
  assert.ok(colecao.includes("if (open) $('logout').focus();"));
  assert.ok(!colecao.includes('pointerenter'));
  assert.ok(!colecao.includes('#acct:hover'));
});
