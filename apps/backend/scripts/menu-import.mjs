import 'reflect-metadata';
import { Database } from '../dist/database.js';
import { importCatalog } from './import-catalog.ts';

const db = new Database();
try {
  console.log('Menu drafts', await db.transaction(importCatalog));
} finally {
  await db.onModuleDestroy();
}
