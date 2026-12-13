# Pretty Poison — base de liberação automática (pronta entrega)

Base local, **ainda não publicada**, para vender somente áudios/vídeos de
pronta entrega com Pix do Mercado Pago e download privado temporário após a
confirmação do pagamento. Combos, Carbon Copy, Arquétipos e encomendas ficam
fora deste sistema e continuam no fluxo atual do site.

Nada aqui foi enviado ao GitHub, publicado na Vercel ou configurado no
Mercado Pago nesta etapa.

## Arquitetura

- `public/checkout.html` — checkout dos produtos prontos: lista produtos
  ativos do servidor, pede nome/e-mail/WhatsApp opcional, mostra Pix copia e
  cola/QR, consulta o status e mostra os downloads após aprovação.
- `public/admin.html` — área administrativa protegida por senha para cadastrar
  produto pronto com nome, descrição, benefícios, como ouvir, preço,
  ativo/inativo e arquivo.
- `colecao.html` — **Minha coleção**: conta da cliente com e-mail e senha,
  histórico de compras pagas de pronta entrega e download permanente para a
  dona da compra (download como anexo pela rota do próprio site).
- `api/` — Vercel Functions (Node.js):
  - `GET /api/products`
  - `POST /api/checkout`
  - `GET|POST /api/orders/:id` (POST consulta o Mercado Pago)
  - `POST /api/orders/:id/downloads`
  - `GET|HEAD /api/download?token=...` (entrega o arquivo como anexo,
    com Range/retomada; a URL assinada do Blob fica só no servidor)
  - `POST /api/webhooks/mercado-pago`
  - `POST /api/admin/login`, `GET|POST /api/admin/products`,
    `POST /api/admin/upload`
  - `POST /api/account?action=register`, `POST /api/account?action=login`,
    `POST /api/account?action=confirm-email`,
    `POST /api/account?action=resend-confirmation`,
    `POST /api/account?action=logout`, `GET /api/account?action=me`,
    `GET /api/account?action=collection`, `POST /api/account?action=download`
- `lib/domain.js` — regras: preço sempre do catálogo do servidor, recusa de
  item `kind != "ready"` ou inativo, pedido, idempotência de status, grants de
  download com expiração e limite.
- `lib/mercado-pago.js` — API de Orders: `POST /v1/orders` com
  `processing_mode: "automatic"`, `payment_method: { id: "pix", type:
  "bank_transfer" }`, `X-Idempotency-Key` = ID do pedido local,
  `external_reference` = ID do pedido local; consulta `GET /v1/orders/:id`;
  validação HMAC-SHA256 do webhook (`x-signature`/`x-request-id`).
  Só libera com `status: "processed"` + `status_detail: "accredited"`,
  conferindo referência e valor na consulta ao provedor.
- `lib/store.js` — persistência no **Vercel Blob privado** já criado
  (`pretty-poison-audios`): arquivos em `products/...`, catálogo em
  `system/catalog.json`, um JSON por pedido em `system/orders/...`, um JSON
  por grant em `system/grants/...` e índice pagamento→pedido. Leituras JSON
  usam `useCache: false` para não ler estado velho. Como a URL assinada do
  Blob não aceita `Content-Disposition: attachment`, o download usa
  `issueSignedToken` + `presignUrl` só no servidor e entrega em streaming
  pela rota `/api/download`, com nome amigável, tipo/tamanho e Range. Isso
  faz o iPhone salvar o arquivo em vez de abrir o reprodutor.
  Upload do admin é direto do navegador para o Blob privado via URL
  pré-assinada (`uploadPresigned` + `handleUploadPresigned`), sem passar o
  arquivo pela Function e sem upload público.
- `lib/email.js` — e-mails automáticos opcionais via **Brevo**, desligados
  por padrão, na estética rosa/pastel da loja. Se `BREVO_API_KEY` e
  `EMAIL_FROM` estiverem configurados: cadastro envia **Confirmar meu
  e-mail**, a confirmação envia boas-vindas uma única vez e o Pix pago envia
  a confirmação de compra uma vez (webhook ou consulta). Defina
  `PUBLIC_BASE_URL` para os links não dependerem do header Host. Falha ou
  ausência do Brevo não apaga conta nem bloqueia pagamento/download; a
  confirmação pode ser reenviada. Não há WhatsApp automático.

### Por que Blob JSON e não banco novo agora?

Para baixo volume e custo zero, reaproveitar o Blob privado evita criar outra
conta/serviço. Catálogo tem um único escritor (admin); pedidos e grants são
objetos separados por ID, o que reduz conflito. Limitações honestas:

- Não há transação: webhook e polling simultâneos podem ler/escrever o mesmo
  pedido; as transições são idempotentes e `paidAt` não muda em repetição.
- Contagem de downloads é ler-incrementar-gravar: cliques simultâneos no
  mesmo link podem passar um pouco do limite. Para volume maior, relatórios
  ou limite rígido, migrar pedidos/grants para Postgres (ex.: Neon gratuito
  via Marketplace da Vercel) — Pretty precisaria conectar esse banco ao
  projeto e as variáveis seriam injetadas pela Vercel. Não foi criado nada.
- Operações do Blob contam no plano gratuito (ver limites abaixo): polling
  da tela é a cada 15s e o webhook é o caminho principal.

## Rodar e testar localmente (mocks, sem credenciais)

```bash
npm install
npm test
npm run dev
```

`npm run dev` sobe em `http://localhost:3000` com loja em memória, pagamento
falso, produto de teste ativo e senha de admin local `dev-admin-local-only`. O pagamento
falso aprova na consulta de status para exercitar a liberação. Isso é só
desenvolvimento: nenhum Pix real é gerado. O upload do admin retorna
`upload_only_on_vercel` localmente — upload real só é testável em
Preview/produção com o Blob privado conectado. A página admin importa o SDK
client de `esm.sh` (CDN); antes do lançamento, avaliar bundlar esse SDK no
próprio projeto para não depender de terceiro na tela de login/upload.

Testes automatizados (`node --test`) cobrem: catálogo público sem pathname
privado, preço do servidor, recusa de combo/inativo, download antes/depois do
pagamento, status não aprovado, idempotência, conferência de
referência/valor, expiração/limite de download, admin sem autenticação,
criação da order Pix, assinatura do webhook e fluxo HTTP local completo.

## Variáveis de ambiente (só nomes)

Ver `.env.example`. Pretty deve colar os valores **diretamente na Vercel**
(Project → Settings → Environment Variables), nunca enviar no chat:

Obrigatórias para funcionar de verdade:

- `MERCADO_PAGO_ACCESS_TOKEN` — Access Token da aplicação Pretty Poison
  (teste primeiro; produção depois). Fica só no servidor.
- `MERCADO_PAGO_WEBHOOK_SECRET` — assinatura secreta gerada ao cadastrar o
  webhook no painel do Mercado Pago.
- `TOKEN_SECRET` — segredo longo e aleatório para tokens de
  pedido/download/sessão admin.
- `ADMIN_PASSWORD` — senha forte e única da área administrativa.

Ajustes: `SEED_TEST_PRODUCT` (`true` só em teste), `MERCADO_PAGO_TEST_APRO`
(`true` só no teste sandbox Pix), `DOWNLOAD_TTL_HOURS` (padrão 48),
`MAX_DOWNLOADS_PER_PRODUCT` (padrão 2), `SIGNED_URL_TTL_MINUTES` (padrão 15),
`MAX_FILE_MB` (padrão 250).

Opcionais de e-mail via Brevo: `BREVO_API_KEY` (gerar em Brevo → Settings →
SMTP & API → API Keys), `EMAIL_FROM` (remetente verificado em Brevo →
Settings → Senders, Domains, IPs → Senders), `EMAIL_FROM_NAME` (padrão
`Pretty Poison`) e `PUBLIC_BASE_URL` (URL pública do site usada nos links do
e-mail). Cole os valores somente na Vercel. Um Gmail pode ser verificado
como remetente para teste, mas domínios gratuitos não podem ser autenticados
e o Brevo pode trocar o domínio exibido por `@brevosend.com`; para vender,
prefira domínio próprio autenticado no Brevo. Sem essas variáveis, o e-mail
fica desligado e cadastro/compra/download continuam funcionando, mas a
coleção só libera compras depois que o e-mail for confirmado com o Brevo
configurado e um reenvio, se necessário.

A conexão do Blob injeta as variáveis de OIDC automaticamente
(`BLOB_STORE_ID`/`VERCEL_OIDC_TOKEN`/`BLOB_WEBHOOK_PUBLIC_KEY`); não é preciso
colar token do Blob se a conexão estiver em OIDC. Confirmar no Preview que
`BLOB_WEBHOOK_PUBLIC_KEY` foi injetada — sem ela o upload do admin retorna
erro de configuração. Não usar **Revoke Token** agora.

## Publicar/testar de verdade (passos futuros, ainda não feitos)

1. Criar uma branch no GitHub e copiar `api/`, `lib/`, `package.json`,
   `package-lock.json`, `checkout.html` e `admin.html` (de `public/`) para a
   raiz, sem alterar combos/encomendas. Ver `docs/INTEGRACAO-INDEX.md`.
2. **Preview x Production:** o Blob foi conectado aparentemente só em
   Production, então Preview não enxerga o store. Criar um segundo Blob
   privado de teste conectado só em Preview (recomendado). Não conectar o
   store real em Preview: código de teste poderia ler/apagar dados reais e
   consumir as mesmas cotas. Não conectar Development sem necessidade.
3. Na Vercel, preencher as variáveis acima em Preview com credenciais de
   **teste** do Mercado Pago, `SEED_TEST_PRODUCT=true` e
   `MERCADO_PAGO_TEST_APRO=true`.
4. No Mercado Pago Developers, na aplicação Pretty Poison, cadastrar webhook
   de **teste** apontando para
   `https://<preview>/api/webhooks/mercado-pago`, evento **Order**, e colar a
   assinatura secreta gerada em `MERCADO_PAGO_WEBHOOK_SECRET` na Vercel.
   Confirmar que a conta recebedora tem chave Pix cadastrada (pré-requisito
   para oferecer Pix).
5. Testar o produto de teste: checkout → Pix sandbox → status aprovado →
   download. Atenção: no teste Pix da API de Orders, `qr_code_base64` pode
   vir vazio; a tela mostra o copia e cola como fallback. Se o Access Token
   de teste for recusado, validar a alternativa documentada de conta de teste
   vendedora antes de seguir.
6. Cadastrar um arquivo real pequeno pelo admin, conferir upload privado,
   compra de teste e download. Só depois ativar credenciais de produção,
   webhook de produção, `SEED_TEST_PRODUCT=false`,
   `MERCADO_PAGO_TEST_APRO=false` e produtos reais ativos.
7. Depois que o código novo estiver publicado e usando OIDC, tratar o botão
   **Revoke Token** do Blob conforme o aviso da Vercel.

## Limites gratuitos e riscos

- Blob Hobby exibido para a conta: **1 GB** de armazenamento, **10 GB/mês**
  de transferência, 10 mil operações simples e 2 mil avançadas/mês. Vídeos de
  até 5 minutos podem caber, mas depende dos MB: ex. 100 MB por vídeo = 10
  vídeos no limite de armazenamento e ~100 downloads/mês no limite de
  transferência. Comprimir a imagem (se quase parada) sem degradar o áudio
  ajuda muito. Se estourar, o Blob pode ficar indisponível até a janela de
  uso passar — acompanhar em Usage e não prometer gratuidade ilimitada.
- Mercado Pago cobra taxa por venda Pix (estimativa anterior: 0,99% no
  recebimento imediato, a confirmar na conta). Não é assinatura.
- **Plano Hobby da Vercel é só para uso pessoal/não comercial** nos Termos da
  Vercel. Tecnicamente as cotas podem caber em baixo volume, mas vender pelo
  Hobby não é contratualmente seguro. Antes de vender de verdade, decidir
  esse ponto com a Pretty: se exigir plano pago, parar e reavaliar — a
  instrução dela é não assinar nada.
- Link de download pode ser compartilhado por quem comprou até expirar/atingir
  o limite; a sessão de retomada/Range é curta (15 min por padrão), mas o
  token do pedido dura 30 dias. Não há DRM.
- E-mail automático não está ativo sem provedor/domínio; a cliente precisa
  guardar o link da tela de confirmação. Recuperação por e-mail/WhatsApp
  exigiria desenho adicional.
- Admin usa uma senha única + cookie de sessão assinado (12h, HttpOnly).
  Usar senha forte; não há usuários múltiplos nem 2FA nesta base.

## Minha coleção e confirmação de e-mail

- Senhas de clientes usam scrypt com salt aleatório; nunca são guardadas em
  texto puro. A sessão usa cookie assinado `HttpOnly`, `SameSite=Lax` e
  `Secure` fora de desenvolvimento, com rate limit e erros genéricos.
- Ao criar conta, o servidor guarda só o hash de um token aleatório de
  confirmação, válido por 24 horas e de uso único. O link abre
  `colecao.html` e só confirma ao tocar em **Confirmar meu e-mail** (evita
  consumo por scanner de e-mail). Depois da confirmação, sai um e-mail de
  boas-vindas uma única vez. Reenvio tem espera mínima e limite, invalida o
  link anterior e responde sempre igual, sem revelar se a conta existe.
- Login é liberado antes de confirmar, mas conta não confirmada não lista
  nem baixa compras, nem reivindica compras anteriores. Compras são ligadas
  ao e-mail normalizado; logada **e confirmada** ao comprar, o servidor usa
  o e-mail da conta. Compras pagas anteriores com o mesmo e-mail aparecem
  depois da confirmação. Contas antigas de teste sem confirmação seguem
  esse caminho: entram e reenviam a confirmação pela Minha coleção.
- Na coleção logada, baixar é permanente: não usa o grant de 48h/2 downloads
  do link pós-compra, que continua funcionando separadamente. Nos dois
  caminhos, o arquivo é entregue como anexo pela rota do site; Range e
  retomada da mesma sessão não consomem outro download do grant. Reembolso
  ou chargeback bloqueia os dois caminhos.
- **Limitação antes de produção:** ainda não há recuperação de senha.
  Configurar antes de vender de verdade.

## Referências oficiais

- Mercado Pago Pix (Orders): https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix
- Criar order: https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/create-order/post
- Webhooks/assinatura: https://www.mercadopago.com.br/developers/en/docs/checkout-api-orders/notifications.md
- Credenciais: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/resources/credentials.md
- Vercel Private Blob/OIDC/signed URLs: https://vercel.com/changelog/vercel-private-blob-is-now-generally-available
- Preços/limites Vercel: https://vercel.com/pricing


## Correções da revisão crítica incorporadas

- Grant de download único por (pedido, produto): reemitir link não reseta
  contagem nem expiração, ancorada em `paidAt + TTL`.
- Webhook força reconsulta e aplica reembolso/chargeback mesmo em pedido
  pago; polling não regride estado. Só `processed/accredited` libera.
- Drivers falsos (`PAYMENT_DRIVER=fake`, `STORE_DRIVER=memory`), produto de
  teste e `MERCADO_PAGO_TEST_APRO` são recusados em `VERCEL_ENV=production`;
  segredos fracos também. Configuração numérica é validada em faixas sãs.
- Webhook resolve o pedido só pelo `data.id` assinado, com janela de frescor
  da assinatura; evento assinado desconhecido responde 200 sem retry infinito.
- Checkout aceita chave de idempotência do cliente: retry não cria segundo Pix.
- Catálogo malformado falha fechado sem sobrescrever; transições de pedido são
  monotônicas. Cadastro de produto confere o arquivo no Blob (`head`) antes de
  salvar e não converte encomenda em pronta entrega.
- Corpo JSON limitado a 64 KB, timeouts nas chamadas externas, rate limit em
  login/checkout e polling de 15s que pausa com a aba oculta.
