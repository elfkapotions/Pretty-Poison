import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailAdapter } from '../lib/email.js';

test('anúncio de cupom: elegante, com código, teste só para a dona', async () => {
  let payload;
  const email = createEmailAdapter(
    { BREVO_API_KEY: 'teste', EMAIL_FROM: 'prettypoisoncontact@gmail.com' },
    async (url, opts) => { payload = JSON.parse(opts.body); return { ok: true, status: 201 }; },
  );
  const r = await email.sendCouponAnnouncement({
    toEmail: 'prettypoisoncontact@gmail.com', toName: 'Pretty', test: true,
    coupon: { code: 'MUSA10', type: 'percent', value: 10, active: true, expiresAt: '2027-01-31T23:59:59-03:00' },
    storeUrl: 'https://prettypoison.vercel.app/',
  });
  assert.equal(r.sent, true);
  assert.deepEqual(payload.to, [{ email: 'prettypoisoncontact@gmail.com', name: 'Pretty' }]);
  assert.equal(payload.sender.name, 'Pretty Poison');
  assert.match(payload.subject, /\[Teste\] ♡ Cupom de desconto na Pretty Poison/);
  assert.match(payload.htmlContent, /10% de desconto/);
  assert.match(payload.htmlContent, /MUSA10/);
  assert.match(payload.htmlContent, /Vale até 31\/01\/2027/);
  assert.match(payload.htmlContent, /Ver na loja/);
  assert.match(payload.htmlContent, /nenhuma cliente recebeu/);
  assert.match(payload.textContent, /MUSA10/);
});
