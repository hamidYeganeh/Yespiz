import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env') || existsSync('.env.local'))
  throw Error('Local configuration already exists. Existing files were not changed.');
const key = () => randomBytes(32).toString('hex');
const url = role => 'postgresql://' + role + ':' + key() + '@127.0.0.1:5432/yespiz';
const values = {
  DATABASE_URL: url('yespiz_app'),
  MIGRATION_DATABASE_URL: url('yespiz_migrate'),
  OTP_SECRET: key(),
  CRON_SECRET: key(),
  DISPATCH_SECRET: key(),
  SMTP_URL: 'smtp://127.0.0.1:1125',
  SMTP_FROM: 'Yespiz <dev@yespiz.test>',
};
const env = readFileSync('.env.example', 'utf8').replace(
  /^([A-Z_]+)=$/gm,
  (line, name) => values[name] ? name + '=' + values[name] : line,
);
const options = { flag: 'wx', mode: 0o600 };
writeFileSync('.env.local', 'POSTGRES_PASSWORD=' + key() + '\n', options);
writeFileSync('.env', 'NODE_ENV=development\nHOST=127.0.0.1\nPORT=7030\n'+env, options);
