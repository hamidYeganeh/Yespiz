import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {migrate} from '../../apps/backend/src/migrations.ts';
const require=createRequire(resolve('package.json'));
const pg=require('pg');
const stem='qa_restore_'+randomBytes(10).toString('hex');
const opts={user:'postgres',password:process.env.POSTGRES_PASSWORD,host:'127.0.0.1',port:5432};
const run=async(database,fn)=>{const c=new pg.Client({...opts,database});await c.connect();try{return await fn(c)}finally{await c.end()}};
const docker=(args,input)=>execFileSync('docker',['compose','--env-file','.env.local','exec','-T','db',...args],{input,maxBuffer:32000000});
const schema=c=>migrate({query:(...args)=>c.query(...args),script:sql=>c.query(sql)},resolve('migrations'));
const snapshot=async c=>(await c.query("SELECT (SELECT count(*) FROM schema_migrations) migrations,(SELECT count(*) FROM information_schema.tables WHERE table_schema='public') tables,(SELECT count(*) FROM qa_marker) markers,(SELECT sum(n) FROM qa_marker) total,(SELECT count(*) FROM payment_settings) payment_config,has_table_privilege('yespiz_app','orders','UPDATE') can_update")).rows[0];
await run('postgres',async master=>{
 const made=[],a=stem+'_a',b=stem+'_b';
 try{
  for(const name of [a,b]){await master.query('CREATE DATABASE '+name+' TEMPLATE template0');made.push(name)}
  const first=await run(a,async c=>{
   await c.query('GRANT CREATE,USAGE ON SCHEMA public TO yespiz_migrate; GRANT USAGE ON SCHEMA public TO yespiz_app; ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO yespiz_app; ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO yespiz_app; SET ROLE yespiz_migrate');
   await schema(c);
   await c.query("CREATE TABLE qa_marker(n int PRIMARY KEY);INSERT INTO qa_marker SELECT generate_series(1,500); RESET ROLE");
   return snapshot(c);
  });
  const dump=docker(['pg_dump','-U','postgres','-Fc',a]);
  const start=Date.now();
  docker(['pg_restore','-U','postgres','--exit-on-error','-d',b],dump);
  const elapsed=Date.now()-start;
  await run(b,async c=>{
   const second=await snapshot(c);
   assert.deepEqual(first,second);assert.ok(second.can_update);assert.equal(second.total,'125250');
   await c.query('SET ROLE yespiz_migrate');assert.equal((await schema(c)).length,0);
   await c.query('RESET ROLE;SET ROLE yespiz_app;SELECT count(*) FROM orders;SELECT count(*) FROM accounts');
   console.log('PASS restored test schema, marker rows, ACL and migration replay',second,'ms',elapsed);
  });
  const runtime=new URL(require('node:util').parseEnv(require('node:fs').readFileSync('.env','utf8')).DATABASE_URL);
  assert.equal(runtime.host,'127.0.0.1:5432');assert.equal(runtime.username,'yespiz_app');runtime.pathname='/'+b;
  process.env.DATABASE_URL=runtime.href;
  for(const key of ['YESRIDE_FCM_KEY','YESRIDE_APNS_KEY','RESEND_API_KEY','STRIPE_SECRET_KEY'])process.env[key]='';
  const {Database}=await import('../../apps/backend/dist/database.js');
  const {createWorker}=await import('../../apps/backend/dist/features/fulfillment/worker.js');
  const controller=new AbortController(),db=new Database();
  const work=createWorker(db).run(controller.signal);
  try{
   const read=async()=>db.transaction(async sql=>(await sql.query('SELECT heartbeat_at FROM dispatch_worker WHERE singleton')).rows[0]?.heartbeat_at?.getTime());
   await new Promise(r=>setTimeout(r,1400));const startBeat=await read();
   await new Promise(r=>setTimeout(r,5600));const endBeat=await read();
   assert.ok(startBeat && endBeat>startBeat);console.log('PASS persistent worker heartbeat interval ms',endBeat-startBeat);
  }finally{controller.abort();await work;await db.onModuleDestroy()}
 }finally{for(const name of made)if(/^qa_restore_[a-f0-9]{20}_[ab]$/.test(name))await master.query('DROP DATABASE '+name);console.log('Removed test databases',made.length)}
});
