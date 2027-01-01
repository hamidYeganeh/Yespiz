// Account and menu services can run independently of dispatch. A deployment
// accepting orders must also be able to process and deliver them.
export function missingOrderingConfig(full = false) {
  // Dispatch, courier authentication and fees are common to cash and card.
  const keys = ['CRON_SECRET', 'YESRIDE_DELIVERY_CENTS',
    'TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET'];
  if (full) keys.push('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
    'YESRIDE_FCM_PROJECT', 'YESRIDE_FCM_EMAIL', 'YESRIDE_FCM_KEY');
  const missing = keys.filter(key => !process.env[key]?.trim());
  if (!process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() && !process.env.TWILIO_FROM?.trim())
    missing.push('TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM');
  return missing;
}

export function livePayments() {
  const production = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  const delivery = !production || (!missingOrderingConfig().length &&
    (process.env.CRON_SECRET?.trim().length ?? 0) >= 16 &&
    /^[1-9]\d{0,6}$/.test(process.env.YESRIDE_DELIVERY_CENTS ?? ''));
  const stripe = !production || (!!process.env.STRIPE_WEBHOOK_SECRET?.trim() &&
    /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? ''));
  return { delivery, stripe };
}
