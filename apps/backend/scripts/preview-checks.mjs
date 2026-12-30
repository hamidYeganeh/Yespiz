import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// Preview tests use ephemeral PGlite. Never pass deployment credentials to tests.
if (process.env.VERCEL_ENV === 'preview') {
  const env = { PATH: process.env.PATH, CI: 'true', NODE_ENV: 'test' };
  const run = (command, ...args) =>
    execFileSync(command, args, { env, stdio: 'inherit' });
  const shared = existsSync('../application/src/shared/base-menu.ts');
  run('oxlint', '--type-aware', '--deny-warnings', 'src/', 'test/');
  if (shared) {
    run(process.execPath, '--test', '../application/scripts/recipe-rules.test.mjs');
    run('vitest', 'run', '--maxWorkers=2');
    run('vitest', 'run', '--config', 'vitest.config.e2e.ts', '--maxWorkers=2');
  } else {
    console.warn('Backend-only checkout. Enable files outside the root directory for cross-app tests.');
    run('vitest', 'run', '--maxWorkers=2', '--exclude', '**/guest-cart.spec.ts');
    run('vitest', 'run', '--config', 'vitest.config.e2e.ts', '--maxWorkers=2',
      '--exclude', '**/catalog.e2e-spec.ts', '--exclude', '**/roles.e2e-spec.ts');
  }
}
