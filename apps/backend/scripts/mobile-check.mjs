// Read-only local preflight. Never print configuration values or contact a provider.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const root = resolve(import.meta.dirname, '../..');
const errors = new Set();
const problem = (app, key) => errors.add(app + ' / ' + key);
const read = (app) => {
  const env = {};
  for (const name of ['.env', '.env.production', '.env.local', '.env.production.local']) {
    const file = resolve(root, app, name);
    if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, 'utf8')));
  }
  return { ...env, ...process.env };
};
const backend = read('backend');
const app = read('application');
const ride = read('yesride');
const requireNames = (label, env, keys) => {
  for (const key of keys) if (!env[key]?.trim()) problem(label, key);
};
const id = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/;
for (const [name, env, android, ios] of [
  ['application', app, 'NEXT_PUBLIC_YESPIZ_ANDROID_ID', 'NEXT_PUBLIC_YESPIZ_IOS_ID'],
  ['yesride', ride, 'YESRIDE_ANDROID_ID', 'YESRIDE_IOS_BUNDLE_ID'],
]) {
  for (const key of [android, ios]) {
    if (!id.test(env[key]) || /\.(demo|debug|qa\d*)$/.test(env[key])) problem(name, key);
  }
  requireNames(name, env, ['NEXT_PUBLIC_LEGAL_NAME', 'NEXT_PUBLIC_LEGAL_ADDRESS', 'NEXT_PUBLIC_RETENTION_NOTICE']);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.NEXT_PUBLIC_PRIVACY_EMAIL || '')) problem(name, 'NEXT_PUBLIC_PRIVACY_EMAIL');
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?\/api\/v1$/i.test(env.NEXT_PUBLIC_YESPIZ_API_URL || '') ||
      /localhost|127\.0\.0\.1|\.invalid\//i.test(env.NEXT_PUBLIC_YESPIZ_API_URL)) problem(name, 'NEXT_PUBLIC_YESPIZ_API_URL');
  // Gradle reads the signing variables from its process environment.
  requireNames(name, process.env, ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEY_ALIAS']);
  if (process.env.ANDROID_KEYSTORE_PATH && (!existsSync(process.env.ANDROID_KEYSTORE_PATH) || /debug\.keystore$/i.test(process.env.ANDROID_KEYSTORE_PATH)))
    problem(name, 'ANDROID_KEYSTORE_PATH');
}
if (app.NEXT_PUBLIC_YESPIZ_ANDROID_ID && app.NEXT_PUBLIC_YESPIZ_ANDROID_ID === ride.YESRIDE_ANDROID_ID) problem('android', 'duplicate app ID');
if (app.NEXT_PUBLIC_YESPIZ_IOS_ID && app.NEXT_PUBLIC_YESPIZ_IOS_ID === ride.YESRIDE_IOS_BUNDLE_ID) problem('ios', 'duplicate bundle ID');
if (!app.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_live_')) problem('application', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY');
if (!backend.STRIPE_SECRET_KEY?.startsWith('sk_live_')) problem('backend', 'STRIPE_SECRET_KEY');
if (app.NEXT_PUBLIC_GOOGLE_PLAY_URL && !app.NEXT_PUBLIC_GOOGLE_PLAY_URL.startsWith('https://play.google.com/store/apps/details?id=' + app.NEXT_PUBLIC_YESPIZ_ANDROID_ID)) problem('application', 'NEXT_PUBLIC_GOOGLE_PLAY_URL');
if (app.NEXT_PUBLIC_APP_STORE_URL && !app.NEXT_PUBLIC_APP_STORE_URL.startsWith('https://apps.apple.com/')) problem('application', 'NEXT_PUBLIC_APP_STORE_URL');
for (const dir of ['public', 'out', 'out-web']) {
  const path = resolve(root, 'application', dir);
  if (existsSync(path) && readdirSync(path, { recursive: true }).some(file => /\.(apk|aab|ipa)$/i.test(file)))
    problem('application', 'installer in ' + dir);
}
if (ride.NEXT_PUBLIC_YESRIDE_PUSH !== '1') problem('yesride', 'NEXT_PUBLIC_YESRIDE_PUSH');
requireNames('backend', backend, ['YESRIDE_FCM_PROJECT', 'YESRIDE_FCM_EMAIL', 'YESRIDE_FCM_KEY', 'YESRIDE_APNS_KEY', 'YESRIDE_APNS_KEY_ID', 'YESRIDE_APNS_TEAM', 'YESRIDE_IOS_BUNDLE_ID']);
if (backend.YESRIDE_APNS_SANDBOX === '1') problem('backend', 'YESRIDE_APNS_SANDBOX');
if (backend.YESRIDE_IOS_BUNDLE_ID !== ride.YESRIDE_IOS_BUNDLE_ID) problem('backend', 'APNs topic mismatch');
try {
  const json = JSON.parse(readFileSync(resolve(root, 'yesride/android/app/google-services.json'), 'utf8'));
  if (!json.client.some(c => c.client_info.android_client_info?.package_name === ride.YESRIDE_ANDROID_ID) ||
      json.project_info.project_id !== backend.YESRIDE_FCM_PROJECT) problem('yesride', 'Firebase app/project mismatch');
} catch { problem('yesride', 'google-services.json'); }
for (const issue of errors) console.error('Check ' + issue);
console.log(errors.size ? 'Blocked: ' + errors.size + ' configuration checks' : 'Mobile configuration checks passed. Verify signed devices separately.');
process.exitCode = errors.size ? 1 : 0;
