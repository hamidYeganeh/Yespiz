import type { Request } from 'express';
import type { Sql } from '../../database.js';
import { actor, bearer } from '../../access.js';
import { business } from '../markets/markets.js';

export async function scope(sql: Sql, req: Request) {
  const admin = req.path.includes('admin/');
  const uid = await actor(sql, bearer(req), admin);
  if (!admin) await business(sql, uid);
  return { admin, uid };
}
