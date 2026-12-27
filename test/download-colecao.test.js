import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const colecao = readFileSync(new URL('../colecao.html', import.meta.url), 'utf8');

// Relato dela (2026-12-26, fotos do PC): na Minha coleção, apertar "Baixar"
// mostrava "Não consegui baixar agora. Tente de novo." e nada baixava, em
// qualquer áudio. Causa: o clique chamava window.__dl(...), função que não
// existe em nenhuma página; a API até entregava a URL, mas o erro caía no
// catch e virava a mensagem. O botão tem que navegar de verdade para a
// rota de download do próprio site, como já faz a tela de comprar.
test('botão Baixar da coleção navega para a URL de download', () => {
  assert.ok(!colecao.includes('__dl'), 'não pode chamar função inexistente');
  const clique = colecao.slice(
    colecao.indexOf("api('/api/account?action=download'"),
    colecao.indexOf('showDownloadError();'),
  );
  assert.match(clique, /document\.createElement\('a'\)/);
  assert.match(clique, /link\.href = download\.url;/);
  assert.match(clique, /link\.download = download\.filename \|\| '';/);
  assert.match(clique, /link\.click\(\);/);
});
