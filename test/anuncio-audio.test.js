import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailAdapter } from '../lib/email.js';

test('anúncio de áudio novo: mistério, sem preço, teste só para a dona', async () => {
  let payload;
  const email = createEmailAdapter(
    { BREVO_API_KEY: 'x', EMAIL_FROM: 'prettypoisoncontact@gmail.com', EMAIL_FROM_NAME: 'Pretty Poison', PUBLIC_BASE_URL: 'https://prettypoison.vercel.app' },
    async (url, opts) => { payload = JSON.parse(opts.body); return { ok: true, status: 201 }; },
  );
  const r = await email.sendNewAudioAnnouncement({
    toEmail: 'prettypoisoncontact@gmail.com', toName: 'Pretty', test: true,
    product: { name: '𓆩♡𓆪 Dream Body: Alcance Seu Corpo dos Sonhos', priceCents: 1490 },
    storeUrl: 'https://prettypoison.vercel.app/',
    coverUrl: 'https://prettypoison.vercel.app/api/account?action=product-cover&productId=ideal-body',
  });
  assert.equal(r.sent, true);
  assert.deepEqual(payload.to, [{ email: 'prettypoisoncontact@gmail.com', name: 'Pretty' }]);
  assert.equal(payload.sender.name, 'Pretty Poison');
  assert.match(payload.subject, /\[Teste\] ♡ Tem um desejo novo esperando por você: Dream Body/);
  // Mistério: nada de preço, subtítulo ou liberação no e-mail.
  assert.doesNotMatch(payload.htmlContent, /R\$/);
  assert.doesNotMatch(payload.htmlContent, /Alcance Seu Corpo dos Sonhos/);
  assert.doesNotMatch(payload.htmlContent, /liberação automática/);
  assert.doesNotMatch(payload.textContent, /R\$/);
  assert.match(payload.htmlContent, /Alguns desejos a gente guarda\. Outros, a gente escuta\./);
  assert.match(payload.htmlContent, /não vou contar tudo por aqui/);
  assert.match(payload.htmlContent, /product-cover/);
  assert.match(payload.htmlContent, /Quero conhecer/);
  assert.match(payload.htmlContent, /nenhuma cliente recebeu/);
});
