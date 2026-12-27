import pg from 'pg';

// Only bootstrap the local compose database. Never change existing passwords.
if (process.env.NODE_ENV !== 'development' || !process.env.POSTGRES_PASSWORD)
  throw Error('Expected local development settings');
const db = new pg.Client({
  host: '127.0.0.1', port: 5432, database: 'yespiz',
  user: 'postgres', password: process.env.POSTGRES_PASSWORD,
});
try {
  await db.connect();
  await db.query('BEGIN');
  for (const [key, role] of [
    ['DATABASE_URL', 'yespiz_app'],
    ['MIGRATION_DATABASE_URL', 'yespiz_migrate'],
  ]) {
    const url = new URL(process.env[key]);
    if (url.host !== '127.0.0.1:5432' || url.pathname !== '/yespiz' ||
        url.username !== role || !/^[a-f0-9]{64}$/.test(url.password))
      throw Error('Invalid local connection settings');
    const found = await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role]);
    if (!found.rowCount)
      await db.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + url.password + "'");
  }
  await db.query(`
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT CREATE, USAGE ON SCHEMA public TO yespiz_migrate;
    GRANT USAGE ON SCHEMA public TO yespiz_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO yespiz_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO yespiz_app;
  `);
  await db.query('COMMIT');
} finally {
  await db.end();
}
