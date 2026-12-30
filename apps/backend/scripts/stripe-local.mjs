import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';

const config = parseEnv(
  readFileSync(new URL('../.env', import.meta.url), 'utf8'),
);
const key = config.STRIPE_SECRET_KEY;
const port = Number(config.PORT || 7030);
if (
  !key?.startsWith('sk_test_') ||
  !config.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  throw new Error(
    'Configure local Stripe test credentials and a valid PORT first.',
  );
}
const env = { ...process.env, STRIPE_API_KEY: key };
const cli = process.argv[2] || 'stripe';
const listener = spawn(
  cli,
  [
    'listen',
    '--events',
    'payment_intent.succeeded,payment_intent.payment_failed,payment_intent.canceled',
    '--forward-to',
    'http://127.0.0.1:' + port + '/api/v1/webhooks/stripe',
  ],
  { env, windowsHide: true },
);
listener.on('error', () => {
  console.error('Cannot start Stripe CLI. Provide its executable path.');
  process.exitCode = 1;
});
for (const stream of [listener.stdout, listener.stderr]) {
  stream.setEncoding('utf8');
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/[\r\n]/);
    buffer = lines.pop();
    for (const line of lines) {
      const secret = line.match(/whsec_[A-Za-z0-9]+/)?.[0];
      if (secret && secret !== config.STRIPE_WEBHOOK_SECRET) {
        console.error(
          'Webhook signing secret differs from local configuration.',
        );
        process.exitCode = 1;
        listener.kill();
      } else if (secret)
        console.log('Sandbox listener ready on local port', port);
      else if (/error|failed to/i.test(line))
        console.error('Stripe CLI reported a forwarding error.');
      else if (/payment_intent\.|<--/.test(line))
        console.log(
          line.match(/payment_intent\.\w+|\[\d{3}\]/)?.[0] ?? 'Event delivered',
        );
    }
  });
}
let stopping = false;
listener.on('exit', (code) => {
  if (!stopping) process.exitCode ||= code ?? 1;
});
process.once('SIGINT', () => {
  stopping = true;
  listener.kill();
});
