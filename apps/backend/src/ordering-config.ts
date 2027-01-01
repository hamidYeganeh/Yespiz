// Account and menu services can run independently of dispatch. A deployment
// accepting orders must also be able to process and deliver them.
export function missingOrderingConfig() {
  const keys = [
    'CRON_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
    'TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET',
    'YESRIDE_DELIVERY_CENTS', 'YESRIDE_FCM_PROJECT', 'YESRIDE_FCM_EMAIL',
    'YESRIDE_FCM_KEY',
  ];
  const missing = keys.filter(key => !process.env[key]?.trim());
  if (!process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() && !process.env.TWILIO_FROM?.trim())
    missing.push('TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM');
  return missing;
}
