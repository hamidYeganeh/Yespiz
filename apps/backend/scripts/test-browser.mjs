import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const apps = resolve(import.meta.dirname, '../..');
function run(app, task) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', task], {
    cwd: resolve(apps, app),
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_YESPIZ_API_URL: '/api/v1',
      NEXT_PUBLIC_YESRIDE_PUSH: '0',
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: '',
      YESPIZ_SANDBOX_KEY: '',
      YESPIZ_BROWSER_TEST: '1',
      YESPIZ_CASH_BROWSER: '1',
      YESRIDE_NATIVE: '0',
      NEXT_PUBLIC_YESPIZ_TARGET: 'app',
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Native export also updates .next/server/app. Always regenerate web assets
// with a relative API so the browser uses the ephemeral fixture's actual port.
run('frontend', 'build');
run('yesride', 'build');
run('application', 'build');
run('backend', 'test:e2e');
