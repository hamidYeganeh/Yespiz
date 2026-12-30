# Yespiz backend

Run commands from `apps/backend`. This NestJS service uses ESM. Use `.js` extensions for relative imports in TypeScript and `vi.fn()` for Vitest mocks. Check the installed package versions and the [Nest documentation index](https://docs.nestjs.com/llms.txt) before adding dependencies.

`src/main.ts` listens on `PORT` (default 7030). `src/bootstrap.ts` adds the `/api/v1` prefix. Keep the health probes distinct. `GET /api/v1/health/live` checks the process. `GET /api/v1/health/ready` also checks the database.

## Verification

Start with the smallest test that covers the change. Use the requested checks when specified.

- `npm test -- src/app.controller.spec.ts` runs one unit file. `npm test` runs `*.spec.ts` under both `src/` and `test/`.
- `npm run test:e2e -- test/app.e2e-spec.ts` exercises the HTTP routes. The separate e2e config selects `*.e2e-spec.ts`. Use isolated test data.
- `npm run lint` checks source and tests. `npm run build` compiles production source.

## Production evidence

For production issues, use redacted traces or metrics when available. Distinguish local results from production measurements. NestJS Observe is optional. Verify that telemetry is connected before relying on it. If the user requests linking, run `npx @nestjs/observe link --no-browser` and let them approve the code. Never print or commit credentials or .env contents.
