# Migração da loja para a Cloudflare — guia

A loja atual (Vercel) continua no ar o tempo todo. A nova nasce ao lado,
é testada, e só no final os avisos de pagamento passam a apontar para ela.

## ⚠️ Antes de começar: dois pontos para decidir

1. **Armazenamento (R2):** o uso é gratuito até 10 GB, mas a Cloudflare pede
   concluir um cadastro de cobrança (forma de pagamento) para ativar o R2.
   Sem passar do limite gratuito, a fatura é US$ 0. Não ativar sem decidir.
2. **Plano gratuito do Workers:** limite de 10 ms de processamento por
   pedido. A proteção de senha das clientes (scrypt) usa mais que isso, então
   entrar/criar conta pode falhar no gratuito. O plano Workers Paid custa
   US$ 5/mês e resolve. Testar o login na loja nova antes de virar a chave.

Limites do gratuito que servem para a lojinha: 100 mil pedidos/dia,
arquivos estáticos ilimitados, R2 10 GB grátis, envio de arquivo até 100 MB
por vez pelo Admin (o áudio atual tem ~67 MB).

## Passo a passo (conta da Pretty)

### 1. Criar o espaço dos arquivos
1. No painel da Cloudflare, abrir **Storage & databases > R2 > Overview**.
2. Se pedir para ativar o R2 (cadastro de cobrança), **parar e decidir**
   (ponto 1 acima).
3. Tocar em **Create bucket**, nome exatamente: `pretty-poison-files`
4. Location: deixar automático. Tocar em **Create bucket**.
   Não ativar acesso público: o bucket fica privado.

### 2. Criar a loja nova ligada ao GitHub
1. No painel, abrir **Workers & Pages**.
2. Tocar em **Create application** e escolher **GitHub**.
3. Autorizar e escolher o repositório **elfkapotions/Pretty-Poison**.
4. Nome do Worker exatamente: `pretty-poison`
5. Branch de produção: `migracao-cloudflare`
6. Build command: `npm run build:cloudflare`
7. Deploy command: `npx wrangler deploy`
8. Tocar em **Save and Deploy**.

### 3. Colar as chaves (segredos)
Em **Workers & Pages > pretty-poison > Settings > Variables and Secrets >
Add**, tipo **Secret**, um por um, colando os mesmos valores que já estão na
Vercel (nunca mandar no chat nem em foto):

- `MERCADO_PAGO_ACCESS_TOKEN`
- `MERCADO_PAGO_WEBHOOK_SECRET` (troca no final, ver passo 6)
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET` (troca no final, ver passo 6)
- `TOKEN_SECRET` (o mesmo da Vercel, para sessões/links continuarem válidos)
- `ADMIN_PASSWORD`
- `BREVO_API_KEY`
- `EMAIL_FROM` e `EMAIL_FROM_NAME` (tipo Text)
- `PUBLIC_BASE_URL` = endereço novo da loja (ex.: `https://pretty-poison.<conta>.workers.dev`)

Não criar `SEED_TEST_PRODUCT` nem `MERCADO_PAGO_TEST_APRO`.
No fim, tocar em **Deploy**.

### 4. Copiar produtos, capas, áudios, contas e pedidos
1. Na Vercel, no Blob da loja, gerar um token de leitura/escrita
   (`BLOB_READ_WRITE_TOKEN`) e colar como Secret na Cloudflare, junto com
   `MIGRATION_ENABLED` = `true` (tipo Text). Deploy.
2. A Musa chama a rota de migração com a senha do Admin (sem expor dados:
   a cópia é servidor para servidor e a resposta é só contagens).
3. Conferir na loja nova: produtos, capas, Admin, Clientes, Vendas, Cupons.
4. Apagar os segredos `MIGRATION_ENABLED` e `BLOB_READ_WRITE_TOKEN`. Deploy.

### 5. Testar antes de virar
- Abrir a loja nova, entrar no Admin, ver Clientes/Vendas.
- Criar conta de teste e entrar (confere o ponto 2 do plano gratuito).
- A Pretty faz uma compra de teste pequena (Pix) — só ela compra.
  Atenção: enquanto os webhooks apontam para a Vercel, a liberação do teste
  na loja nova pode precisar do passo 6; combinar o horário.

### 6. Virar a chave (horário calmo, com a Musa junto)
1. Rodar a migração de novo com `overwriteJson` para pegar contas/pedidos
   novos desde a primeira cópia.
2. Mercado Pago: trocar a URL do webhook de produção para
   `https://<endereço-novo>/api/webhooks/mercado-pago` (só evento Order)
   e colar a nova assinatura em `MERCADO_PAGO_WEBHOOK_SECRET`.
3. Stripe: criar/editar o destino para
   `https://<endereço-novo>/api/webhooks/stripe` com os mesmos 4 eventos
   `checkout.session.*` e colar a nova assinatura em `STRIPE_WEBHOOK_SECRET`.
4. Confirmar `PUBLIC_BASE_URL` com o endereço novo e dar Deploy.
5. Pretty compra um produto baratinho de teste e confirma: pagou, liberou,
   e-mail chegou, download baixou.
6. Manter a Vercel no ar como reserva por alguns dias, sem divulgar o
   endereço antigo. Só desligar depois de tudo confirmado.

## O que já está pronto no código (branch `migracao-cloudflare`)
- Worker com todas as rotas da loja (produtos, compra, pedidos, download,
  conta/coleção, Admin, cupons, clientes, vendas, webhooks).
- Armazenamento R2 privado com a mesma interface do Blob (JSON + arquivos,
  download com retomada/Range).
- Envio de arquivo/capa pelo Admin funcionando nas duas casas.
- Rota temporária de migração protegida pela senha do Admin.
- Visual e funções sem mudança; a Vercel continua igual.
