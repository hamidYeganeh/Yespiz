import { execFileSync } from 'node:child_process';

// Preview tests use ephemeral PGlite. Never pass deployment credentials to tests.
if (process.env.VERCEL_ENV === 'preview') {
  if (process.env.VERCEL_GIT_COMMIT_REF === 'stabilization/vercel-rc') {
    const { boundary } = await import('./vienna.mjs');
    await boundary();
  }
  const env = { PATH: process.env.PATH, CI: 'true', NODE_ENV: 'test' };
  const run = (command, ...args) =>
    execFileSync(command, args, { env, stdio: 'inherit' });
  run(process.execPath, 'scripts/check-architecture.mjs');
  run('oxlint', '--type-aware', '--deny-warnings', 'src/', 'test/');
  run(process.execPath, '--test', '--test-reporter=spec', '../application/scripts/recipe-rules.test.mjs');
  run('vitest', 'run', '--maxWorkers=2');
  run('vitest', 'run', '--config', 'vitest.config.e2e.ts', '--maxWorkers=2');
}
