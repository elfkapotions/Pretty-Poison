import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ler = (nome) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');
const index = ler('index.html');
const checkout = ler('checkout.html');
const colecao = ler('colecao.html');
const admin = ler('admin.html');

const CLAMP_CELULAR = /@media \(max-width:720px\)\{[^}]*-webkit-line-clamp:2/;

test('título longo resume em 2 linhas só no celular, inteiro no PC', () => {
  // Vitrine, sacola e busca (index), Comprar/baixar, coleção e admin:
  // o corte de 2 linhas vive dentro da media query de celular.
  for (const html of [index, checkout, colecao, admin]) {
    assert.match(html, CLAMP_CELULAR);
    assert.ok(html.includes('Título longo: inteiro no PC, resumido em 2 linhas no celular'));
  }
  // Nenhum clamp de título fora do celular: toda regra com titulo-resumo
  // está na linha da media query.
  for (const html of [index, colecao, admin]) {
    for (const linha of html.split('\n')) {
      if (linha.includes('titulo-resumo{') || linha.includes('titulo-resumo,')) {
        assert.ok(linha.includes('@media (max-width:720px)'), linha.slice(0, 160));
      }
    }
  }
  // Cards/resumos marcados para resumir, com título completo no title.
  assert.ok(index.includes('<h3 class="titulo-resumo" title="\' + esc(p.name) + \'">'.replace(/ \+ /g, '+')));
  assert.ok(index.includes('class="titulo-resumo" title="\' + esc(a.n) + \'">'.replace(/ \+ /g, '+')));
  assert.ok(checkout.includes('name.title = p.name'));
  assert.ok(colecao.includes("name.className = 'titulo-resumo'"));
  assert.ok(admin.includes("nome.className = 'titulo-resumo'"));
});

test('título completo continua no Ver detalhes', () => {
  assert.ok(index.includes('$("#mt").textContent = a.n;'));
  assert.ok(colecao.includes("$('detailTitle').textContent = item.name;"));
});

test('descrição-resumo da Comprar não mostra caracteres de formatação', () => {
  // O vazamento da foto: descrição rica crua como texto.
  assert.ok(!checkout.includes('desc.textContent = p.description'));
  assert.ok(checkout.includes('const resumo = textoLimpo(p.description);'));
  assert.ok(checkout.includes('desc.textContent = resumo;'));
  // textoLimpo tira as tags (textContent do template), remove script/style
  // e junta os espaços; entidades são decodificadas pelo template.
  assert.ok(checkout.includes("tpl.content.querySelectorAll('script,style')"));
  assert.ok(checkout.includes("(tpl.content.textContent || '').replace(/\\s+/g, ' ').trim()"));
});

test('descrição completa renderiza formatação sanitizada, nunca tags cruas', () => {
  assert.ok(index.includes('$("#mDesc").innerHTML = richHtml(x && x.description ? x.description : "");'));
  assert.ok(colecao.includes('richInto(p, item.description);'));
  assert.ok(colecao.includes('richInto(li, text);'));
  assert.ok(colecao.includes('richInto(p, item.usage);'));
});
