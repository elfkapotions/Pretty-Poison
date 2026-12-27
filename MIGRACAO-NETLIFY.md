# Migração da loja para a Netlify — guia

A loja atual (Vercel) continua no ar o tempo todo. A nova nasce ao lado,
é testada, e só no final os avisos de pagamento passam a apontar para ela.
Nada aqui mexe na `main` nem na produção da Vercel: o código novo está só
na branch `migracao-netlify`.

## Antes de começar: o plano gratuito, sem letra miúda

- **Sem cartão e sem cobrança:** a conta nova nasce no plano Free, que
  **não pede cartão** e nunca cobra. Se qualquer tela pedir cartão ou
  upgrade, **parar e chamar a Musa** — não é o caminho certo.
- **300 créditos por mês, com trava:** tudo sai do mesmo pote e, quando
  acaba, a loja **pausa até o mês seguinte** (não gera fatura).
  - Cada publicação de produção (deploy): **15 créditos**.
  - Transferência (visitas + downloads): **20 créditos por GB**
    (300 créditos ≈ 15 GB se fosse só transferência).
  - Pedidos ao servidor: 2 créditos a cada 10 mil.
  - Processamento das Functions: 10 créditos por GB-hora.
  - Na prática: um download do áudio de ~67 MB gasta ~1,3 crédito de
    transferência, e cada deploy de produção gasta 15. Ou seja: **não
    publicar várias vezes seguidas** — juntar as mudanças e publicar uma
    vez só. A página inicial é pesada (~3 MB com imagens), então o teto
    é de alguns milhares de visitas por mês, não ilimitado.
- **Senha das clientes funciona:** a Netlify roda Node de verdade, então
  o scrypt do login/criar conta não tem o problema do plano gratuito da
  Cloudflare.
- **Arquivo grande funciona fatiado:** a Function da Netlify recebe só
  ~4,5 MB por pedido e entrega até 20 MB por resposta. Por isso o envio
  pelo Admin sobe em pedaços de 3 MiB e o download entrega em pedaços de
  até 12 MiB (o navegador pede o resto sozinho). O áudio de ~67 MB baixa
  inteiro; só conferir no teste, no PC e no iPhone.

## Passo a passo (conta da Pretty)

### 1. Criar a conta na Netlify (sem cartão)
1. Abrir `netlify.com` e tocar em **Sign up**.
2. Entrar com o **GitHub** (a mesma conta dona do repositório da loja).
3. Se pedir cartão, plano pago ou upgrade em qualquer tela: **parar**.
   O caminho certo não pede nada disso.

### 2. Importar a loja do GitHub
1. No painel, tocar em **Add new project** (ou **Add new site**) e
   escolher **Import an existing project**.
2. Escolher **GitHub**, autorizar e selecionar o repositório
   **elfkapotions/Pretty-Poison**. Se der para escolher só esse
   repositório, escolher só ele.
3. Nome do site: tentar `pretty-poison` (o endereço fica
   `pretty-poison.netlify.app`). Se já existir, usar um nome parecido e
   anotar o endereço final.
4. **Branch to deploy: `migracao-netlify`** — conferir com calma antes de
   publicar. **Não pode ser `main`** (a `main` é a versão da Vercel e não
   tem a adaptação da Netlify).
5. Build command e publish directory já vêm prontos do arquivo
   `netlify.toml` da branch (`npm run build:netlify` e `dist-netlify`).
   Só conferir; não precisa digitar nada.
6. Ainda não publicar se a tela deixar esperar: primeiro colar as chaves
   do passo 3 (cada publicação de produção custa 15 créditos).

### 3. Colar as chaves (variáveis secretas)
Em **Project configuration > Environment variables > Add a variable**,
uma por uma, colando os **mesmos valores que já estão na Vercel em
Production**. Valores só colados direto na Netlify: **nunca no chat,
nunca em foto**.

- `MERCADO_PAGO_ACCESS_TOKEN`
- `MERCADO_PAGO_WEBHOOK_SECRET` (troca no final, ver passo 6)
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET` (troca no final, ver passo 6)
- `TOKEN_SECRET` (o mesmo da Vercel, para sessões e links continuarem
  valendo)
- `ADMIN_PASSWORD`
- `BREVO_API_KEY`
- `EMAIL_FROM` e `EMAIL_FROM_NAME` (`Pretty Poison`)
- `PUBLIC_BASE_URL` = endereço novo da loja, sem barra no final
  (ex.: `https://pretty-poison.netlify.app`)

Se aparecerem opções de escopo/contexto, deixar as variáveis valendo
para **Production** e para **Functions**. Não colocar em Deploy
Previews nem Branch deploys: prévia compartilha o armazenamento do site,
então prévia com segredo de produção enxergaria os dados reais.

Não criar `SEED_TEST_PRODUCT`, `MERCADO_PAGO_TEST_APRO`,
`PAYMENT_DRIVER`, `STORE_DRIVER` nem `APP_ENV` (o código já força o
modo produção sozinho). Variáveis opcionais (`DOWNLOAD_TTL_HOURS`,
`MAX_DOWNLOADS_PER_PRODUCT`, `SIGNED_URL_TTL_MINUTES`, `MAX_FILE_MB`,
`STRIPE_EXPIRATION_MINUTES`) só copiar se já existirem na Vercel.

Com tudo colado, publicar uma vez: **Deploys > Trigger deploy >
Deploy site**.

### 4. Copiar produtos, capas, áudios, contas e pedidos
1. Na Vercel, no Blob da loja, gerar um token de leitura/escrita
   (`BLOB_READ_WRITE_TOKEN`) e colar como variável na Netlify, junto com
   `MIGRATION_ENABLED` = `true` (só Production). Publicar.
   A Musa guia essa parte pela foto da tela; o token é colado direto na
   Netlify, sem passar pelo chat.
2. A cópia é servidor para servidor, em lotes, protegida pela senha do
   Admin (digitada pela Pretty só na hora combinada, nunca no chat). A
   resposta mostra **só contagens** — nenhum nome de arquivo nem dado de
   cliente aparece.
3. Conferir na loja nova: produtos e capas na vitrine, Admin com
   Clientes, Vendas e Cupons.
4. Não apagar ainda as variáveis da migração se a virada (passo 6) for
   no mesmo dia: apagar junto com a troca dos webhooks e publicar uma
   vez só, para economizar créditos. Se a virada demorar, apagar
   `MIGRATION_ENABLED` e `BLOB_READ_WRITE_TOKEN` logo depois da cópia e
   publicar.

### 5. Testar antes de virar
- Abrir a loja nova no celular e no PC: vitrine, capas, preços.
- Entrar no Admin e conferir Clientes, Vendas e Cupons.
- Criar uma conta de teste e entrar nela (confere o login).
- Baixar um áudio comprado (ou liberado para a conta de teste) até o
  fim, no PC e no iPhone — é o teste do arquivo grande fatiado.
- Enviar um arquivo pelo Admin (pode ser um produto de teste, apagado
  depois) e confirmar que salva.
- Compra de teste pequena no Pix só a Pretty faz, e de preferência já
  no passo 6: enquanto os webhooks apontam para a Vercel, a liberação
  automática na loja nova pode não acontecer do jeito final.

### 6. Virar a chave (horário calmo, com a Musa junto)
1. Rodar a migração de novo (com `overwriteJson`) para pegar contas e
   pedidos novos desde a primeira cópia.
2. Mercado Pago: trocar a URL do webhook de produção para
   `https://<endereço-novo>/api/webhooks/mercado-pago` (só o evento
   Order) e colar a nova assinatura em `MERCADO_PAGO_WEBHOOK_SECRET`
   na Netlify.
3. Stripe: criar/editar o destino para
   `https://<endereço-novo>/api/webhooks/stripe` com os mesmos 4
   eventos `checkout.session.*` e colar a nova assinatura em
   `STRIPE_WEBHOOK_SECRET` na Netlify.
4. Apagar `MIGRATION_ENABLED` e `BLOB_READ_WRITE_TOKEN`, conferir
   `PUBLIC_BASE_URL` com o endereço novo e publicar **uma vez só**.
5. A Pretty compra um produto baratinho de teste e confirma: pagou,
   liberou, e-mail chegou, download baixou inteiro.
6. Manter a Vercel no ar como reserva por alguns dias, sem divulgar o
   endereço antigo. Só desligar depois de tudo confirmado.

Se algo der errado na virada, o caminho de volta é apontar os webhooks
do Mercado Pago e da Stripe de novo para os endereços da Vercel (com as
assinaturas antigas): a loja de lá não foi tocada.

## O que já está pronto no código (branch `migracao-netlify`)
- Function em Node com todas as rotas da loja: produtos, compra Pix e
  Stripe, pedidos, download privado, conta/coleção, Admin (produtos,
  clientes, vendas, cupons), webhooks e e-mail pelo Brevo — os mesmos
  handlers da Vercel, sem mudar visual nem regra de negócio.
- Armazenamento privado no Netlify Blobs (consistência forte), com a
  mesma interface do Blob da Vercel: JSON de catálogo/contas/pedidos e
  arquivos em pedaços, sem URL pública.
- Envio pelo Admin fatiado em 3 MiB com progresso e download fatiado em
  até 12 MiB por resposta, para caber nos limites da Function gratuita.
- Rota temporária de migração protegida pela senha do Admin, em lotes
  com cursor, devolvendo só contagens.
- Travas de produção ligadas fora da Vercel: sem produto de teste, sem
  Pix de teste, Stripe só com chave live e segredo fraco recusado.
- `netlify.toml` pronto: build separa só os arquivos públicos (código,
  testes e ZIPs não vão para a pasta publicada).
