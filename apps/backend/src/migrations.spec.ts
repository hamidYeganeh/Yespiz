import { PGlite } from '@electric-sql/pglite';
import { resolve } from 'node:path';
import { migrate } from './migrations.js';

it('migrates once and enforces independent memberships and review decisions', async () => {
  const pg = new PGlite();
  const run = () => migrate({
    query: (sql, args) => pg.query(sql, args),
    script: sql => pg.exec(sql),
  }, resolve(import.meta.dirname, '../migrations'));
  try {
    expect(await run()).toContain('001_identity.sql');
    expect(await run()).toEqual([]);
    const { rows } = await pg.query<{ id: string }>(
      "INSERT INTO accounts(name,email,email_verified_at) VALUES ('Test','demo@example.org',now()) RETURNING id"
    );
    const uid = rows[0].id;
    const grant = (role: string) => pg.query(
      "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,$2,'account')", [uid,role]
    );
    for (const role of ['CUSTOMER','RIDER','BUSINESS']) await grant(role);
    await expect(grant('BUSINESS')).rejects.toMatchObject({code:'23505'});
    const apply = () => pg.query(
      "INSERT INTO role_requests(user_id,role,details) VALUES($1,'BUSINESS','{}')", [uid]
    );
    await apply();
    await expect(apply()).rejects.toMatchObject({code:'23505'});
    await expect(pg.query("UPDATE role_requests SET status='APPROVED'")).rejects.toMatchObject({code:'23514'});
    expect((await pg.query('SELECT role FROM memberships')).rows).toHaveLength(3);
  } finally {
    await pg.close();
  }
}, 30000);
