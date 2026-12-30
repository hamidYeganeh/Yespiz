import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const key = parseEnv(
  readFileSync(new URL('../.env', import.meta.url), 'utf8'),
).STRIPE_SECRET_KEY;
if (!/^sk_test_[A-Za-z0-9]+$/.test(key ?? ''))
  throw new Error('Stripe sandbox key required');
const system = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    [
      'PATH',
      'SYSTEMROOT',
      'TEMP',
      'TMP',
      'APPDATA',
      'LOCALAPPDATA',
      'USERPROFILE',
      'COMSPEC',
      'HOME',
    ].includes(name.toUpperCase()),
  ),
);
const test = spawnSync(
  process.execPath,
  [
    'node_modules/vitest/vitest.mjs',
    'run',
    '--config',
    'vitest.config.e2e.ts',
    'roles.e2e-spec.ts',
  ],
  {
    cwd,
    windowsHide: true,
    timeout: 200000,
    encoding: 'utf8',
    env: { ...system, YESPIZ_SANDBOX_KEY: key },
  },
);
if (test.status !== 0) {
  console.error(
    'Sandbox order test failed. Check test payments and refunds in Stripe before retrying.',
  );
  process.exitCode = 1;
} else
  console.log(
    'Sandbox order, kitchen acceptance, delivery and both refunds passed.',
  );
