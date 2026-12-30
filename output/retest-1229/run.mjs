// Run with node output/retest-1229/run.mjs after building the three local clients.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
process.chdir(resolve(import.meta.dirname,'../../apps/backend'));
const src=readFileSync('test/catalog.e2e-spec.ts','utf8');
const name='test/personas-'+process.pid+'.e2e-spec.ts';
const spec=src.replace("resolve('browser-test/markets.mjs')","resolve('../../output/retest-1229/personas.mjs')")
  .replace("app.use(express.static(resolve('../application/out')));",
    "app.use(express.static(resolve('../yesride/public'), {index:false})); app.use(express.static(resolve('../application/"+(process.env.QA_SITE?'out-web':'out')+"')));");
if (spec===src) throw Error('Catalog runner changed');
writeFileSync(name,spec,{flag:'wx'});
try {
  const result=spawnSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','--config','vitest.config.e2e.ts',name],{stdio:'inherit',env:{...process.env,YESPIZ_BROWSER_TEST:'1',YESPIZ_LAYOUT_REVIEW:'1'}});
  process.exitCode=result.status??1;
} finally { unlinkSync(name) }
