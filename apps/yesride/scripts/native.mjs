import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const endpoint = process.env.NEXT_PUBLIC_YESPIZ_API_URL;
if (!endpoint || !/^(https:\/\/[a-z\d.-]+(:\d+)?|http:\/\/localhost:7030)\/api\/v1$/i.test(endpoint)) {
  throw Error("Set NEXT_PUBLIC_YESPIZ_API_URL to the HTTPS API including /api/v1 in .env.local.");
}
const cli = createRequire(import.meta.url).resolve("next/dist/bin/next");
const build = spawnSync(process.execPath, [cli, "build"], {
  stdio: "inherit", env: { ...process.env, YESRIDE_NATIVE: "1" },
});
process.exitCode = build.status ?? 1;
