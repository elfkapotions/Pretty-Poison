import { stripeWebhookHandler } from '../../lib/handlers.js';

// A assinatura da Stripe é calculada sobre o corpo bruto; sem isto a
// Vercel pode entregar JSON já interpretado e a verificação falharia.
export const config = { api: { bodyParser: false } };

export default stripeWebhookHandler;
