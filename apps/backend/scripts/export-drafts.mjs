import { writeFileSync } from 'node:fs';
import { catalogEntries } from './import-catalog.ts';
const entries = catalogEntries();
writeFileSync(
  new URL('./menu-drafts.json', import.meta.url),
  JSON.stringify(entries, null, 2) + '\n',
);
console.log('Validated draft products:', entries.length);
