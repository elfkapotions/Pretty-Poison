# Pretty Poison — como funciona o projeto

Este ZIP é uma cópia do código da **versão de teste** do site (branch
`teste-liberacao-automatica` do GitHub), do jeito que ela estava em
13/12/2026. Ele **não** contém senhas, chaves, dados de clientes, pedidos
nem os arquivos de áudio/vídeo. Guarde este ZIP como cópia de segurança do
código.

## Onde cada coisa fica

- **GitHub** (`elfkapotions/Pretty-Poison`): guarda o código.
  - A parte `main` é o **site oficial** que está no ar hoje
    (prettypoison.vercel.app), ainda sem a liberação automática.
  - A parte `teste-liberacao-automatica` é a **versão de teste**, com
    liberação automática, login e Minha coleção. É dela que este ZIP saiu.
- **Vercel** (projeto `pretty-poison`): hospeda o site e roda o código do
  servidor (as pastas `api/` e `lib/`).
  - Production = site oficial.
  - Preview = versão de teste
    (pretty-poison-git-teste-liberacao-automatica-elfka.vercel.app).
- **Vercel Blob** (armazenamento privado): guarda os arquivos pagos e os
  dados do sistema (catálogo, pedidos, contas), fora do alcance do público.
  - `pretty-poison-audios` = oficial (Production).
  - `pretty-poison-audios-teste` = teste (Preview).
- **Mercado Pago** (aplicação “Pretty Poison”): gera o Pix das brasileiras
  e avisa o site quando o pagamento é confirmado.
- **Stripe**: na versão de teste, clientes de fora podem pagar com cartão
  internacional, Apple Pay ou Google Pay na página segura da Stripe. Muse
  não entra na conta Stripe nem recebe a chave; só o servidor de teste na
  Vercel usa a chave restrita de teste colada pela Pretty em Preview.

## Os arquivos principais

- `index.html` — a loja: catálogo, categorias, combos, Carbon Copy,
  Arquétipos, carrinho e a tela “Ver detalhes” com benefícios e como ouvir.
  Nos cards dos áudios prontos ficam só dois botões: **Ver detalhes** e
  **+ Carrinho**.
- `checkout.html` — a página **Comprar**: mostra os áudios escolhidos, pede
  nome e e-mail, gera o Pix ou abre o pagamento com cartão para clientes de
  fora e libera o download depois da confirmação.
  (O nome do arquivo é interno; a cliente vê só “Comprar”.)
- `colecao.html` — **Minha coleção**: criar conta, entrar e baixar de novo
  os áudios já comprados.
- `admin.html` — área da Elfka para cadastrar os áudios de pronta entrega
  (nome, descrição, benefícios, como ouvir, preço e o arquivo). Pede a
  senha de admin.
- `api/` — os endereços que o site chama no servidor (produtos, compra,
  download, conta, admin e o aviso do Mercado Pago).
- `lib/` — o código do servidor: regras de pedido, Pix, Stripe, download privado,
  conta, confirmação por e-mail via Brevo e limites de tentativas.
- `package.json` / `package-lock.json` — configuração do projeto.
- `.env.example` — só os **nomes** das configurações necessárias, sem
  nenhum valor de verdade.
- `README.md` — explicação técnica mais completa.
- `test/` — testes automáticos da conta e dos detalhes.

## Como funciona uma compra (pronta entrega)

1. A cliente escolhe um áudio pronto no catálogo e toca em **+ Carrinho**
   (ou abre **Ver detalhes** e compra por lá).
2. No carrinho, ela toca em **Finalizar compra** e cai na página Comprar já
   com os áudios escolhidos. O link dessa página é assim:
   `checkout.html?produtos=ID-DO-AUDIO` — o ID é o nome curto do produto
   cadastrado no admin. Dá para montar esse link na mão para divulgar um
   áudio específico.
3. Ela preenche nome e e-mail. Brasileira toca para gerar o Pix; cliente de
   fora toca em **Pay by card · Outside Brazil**. O preço vem sempre do
   servidor em reais, nunca da página, então ninguém consegue mudar o valor.
   Se a conta Stripe tiver Adaptive Pricing disponível e ligado, a Stripe
   pode mostrar a moeda local da cliente; se não tiver, mostra reais.
4. Ela paga o Pix no banco ou o cartão na página segura da Stripe. O
   Mercado Pago/Stripe avisa o site automaticamente (esse aviso se chama
   “webhook”) e o site confere o pagamento direto no provedor antes de
   liberar qualquer coisa. Só voltar para a loja não libera.
5. Confirmado o pagamento, a própria página mostra o botão de baixar. Se o
   Brevo estiver configurado, a cliente também recebe um e-mail de
   confirmação com link para baixar e para a Minha coleção.
   **Não precisa enviar comprovante** para os áudios de pronta entrega.
6. O link de download dessa tela vale por 48 horas e até 2 downloads por
   áudio. Ao tocar em baixar, o próprio site entrega o arquivo como anexo
   para o aparelho salvar (no iPhone, em vez de abrir o reprodutor). Se a
   conexão cair e o aparelho retomar o mesmo download, isso não conta como
   outro download. O arquivo continua no Blob privado e nunca fica público.

Combos, Carbon Copy e Arquétipos são encomendas e **não** entram nesse
sistema: continuam pelo formulário/WhatsApp, como sempre foi.

## Login e Minha coleção

- A cliente cria conta com **e-mail e senha** em `colecao.html` (ou pelo
  botão **Entrar** no topo da loja) e recebe pelo Brevo um e-mail na
  estética da loja com o botão **Confirmar meu e-mail**, válido por
  24 horas. Logo depois de confirmar, recebe o e-mail de **boas-vindas**.
- Ela pode entrar antes de confirmar, mas só vê e baixa os áudios depois
  da confirmação. Se o link expirar ou o e-mail não chegar, ela pode
  reenviar a confirmação pela Minha coleção.
- As compras pagas ficam ligadas ao e-mail dela. Se ela comprou antes de
  criar a conta, usando o mesmo e-mail, os áudios aparecem na coleção
  depois que ela confirma o e-mail.
- Logada e confirmada, ela pode **baixar sempre**, sem prazo e sem limite
  de downloads. Também aí o arquivo é entregue como anexo para salvar no
  aparelho, não para abrir no reprodutor.
- A senha não fica guardada de um jeito que dê para ler: fica só uma
  versão protegida dela, no armazenamento privado da Vercel.
- Antes de vender de verdade, ainda falta ligar a **recuperação de senha**.

## Configurações necessárias (só os nomes)

Os valores ficam guardados **somente na Vercel**, nunca neste ZIP nem no
GitHub. Os nomes são:

- `MERCADO_PAGO_ACCESS_TOKEN` — chave do Mercado Pago (teste ou produção).
- `MERCADO_PAGO_WEBHOOK_SECRET` — assinatura secreta do aviso de pagamento.
- `STRIPE_SECRET_KEY` — chave restrita de teste da Stripe (`rk_test_...`),
  colada pela Pretty só em Preview na Vercel. Muse não vê essa chave.
- `STRIPE_WEBHOOK_SECRET` — segredo do aviso de pagamento da Stripe de
  teste, colado pela Pretty só em Preview na Vercel. Muse não vê esse
  segredo.
- `STRIPE_EXPIRATION_MINUTES` — prazo da página de pagamento com cartão.
- `TOKEN_SECRET` — segredo longo que protege os links e a sessão.
- `ADMIN_PASSWORD` — senha da área administrativa.
- `MERCADO_PAGO_TEST_APRO` — só no teste (aprova o Pix falso sozinho).
- `SEED_TEST_PRODUCT` — só no teste (mostra o produto de teste de R$ 1,00).
- `DOWNLOAD_TTL_HOURS`, `MAX_DOWNLOADS_PER_PRODUCT`,
  `SIGNED_URL_TTL_MINUTES`, `MAX_FILE_MB` — ajustes opcionais de prazo,
  limite de downloads e tamanho de arquivo.
- `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `PUBLIC_BASE_URL` —
  confirmação de conta, boas-vindas e confirmação de compra pelo Brevo. Para ligar no teste:
  1. No Brevo, em **Settings → Senders, Domains, IPs → Senders**, adicione e
     verifique o remetente que vai aparecer para a cliente.
  2. Em **Settings → SMTP & API → API Keys**, gere uma chave API.
  3. Na Vercel, cole os valores somente em **Preview** enquanto for teste.
     Nunca mande a chave no chat nem coloque no GitHub.
  Um Gmail pode ser verificado para testar, mas não pode ser autenticado e
  o Brevo pode mostrar `@brevosend.com` no lugar do Gmail. Para vender,
  prefira um domínio próprio autenticado. Sem essas configurações, a compra
  cadastro, compra e download continuam funcionando; só não saem os
  e-mails, e a coleção aguarda a confirmação quando o Brevo for ligado.
- `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY`, `VERCEL_OIDC_TOKEN` — a
  Vercel coloca sozinha ao conectar o Blob; não preencher na mão.

## Avisos importantes

- Este ZIP sozinho **não** coloca o site no ar: para funcionar, o código
  precisa estar na Vercel com o Blob conectado, as configurações acima
  preenchidas e o aviso (webhook) cadastrado no Mercado Pago.
- Os áudios de verdade ainda não foram cadastrados: o catálogo de teste só
  tem produtos de teste. Quando os áudios ficarem prontos, eles entram pelo
  `admin.html`.
- Antes de vender de verdade: trocar as chaves de teste pelas de produção
  (Stripe terá chave restrita live e webhook live separados, só em
  Production, depois de aprovação),
  desligar `SEED_TEST_PRODUCT` e `MERCADO_PAGO_TEST_APRO`, ligar a
  recuperação de senha e decidir a questão do plano
  Hobby da Vercel (que é para uso pessoal/não comercial) — sem assinar nada
  sem a Pretty decidir.
