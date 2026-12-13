// Adaptador opcional de e-mail. Sem RESEND_API_KEY + EMAIL_FROM configurados,
// é no-op: a entrega mínima é a tela de confirmação + link de recuperação do
// pedido. Não prometer WhatsApp automático.
export function createEmailAdapter(env = process.env, fetchFn = fetch) {
  const apiKey = env.RESEND_API_KEY || '';
  const from = env.EMAIL_FROM || '';
  return {
    enabled: Boolean(apiKey && from),
    async sendOrderPaid({ order, downloadUrl }) {
      if (!apiKey || !from) return { sent: false, reason: 'email_not_configured' };
      const response = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from,
          to: [order.customer.email],
          subject: 'Seu áudio Pretty Poison está liberado',
          text: `Olá, ${order.customer.name}! Seu pagamento foi confirmado. Acesse seus downloads: ${downloadUrl}`,
        }),
      });
      return { sent: response.ok, status: response.status };
    },
  };
}
