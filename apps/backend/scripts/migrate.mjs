import pg from 'pg';
import { resolve } from 'node:path';
import { migrate } from '../src/migrations.ts';

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString || !/^postgres(ql)?:\/\//.test(connectionString)) {
  throw new Error('Set MIGRATION_DATABASE_URL to a PostgreSQL database URL');
}
const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  if(process.env.YESRIDE_NEON==='1'){
    await client.query('CREATE SCHEMA IF NOT EXISTS yespiz_ride');
    const result=await client.query('SELECT current_schema() AS name');
    if(result.rows[0].name!=='yespiz_ride') throw Error('Invalid schema');
  }
  const files = await migrate({
    query: (sql, args) => client.query(sql, args),
    script: sql => client.query(sql),
  }, resolve(import.meta.dirname, '../migrations'));
  console.log('Applied migrations', files);
} finally {
  await client.end();
}
