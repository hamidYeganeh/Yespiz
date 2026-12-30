import 'reflect-metadata';
import { Database } from '../dist/database.js';
import { OtpMail } from '../dist/features/identity/otp-mail.js';
import { inviteFirst } from '../dist/features/identity/first-admin.js';

const db = new Database();
const mail = new OtpMail();
let submitted = false;
try {
  await inviteFirst(
    db,
    process.env.FIRST_ADMIN_EMAIL,
    process.env.ADMIN_ORIGIN,
    async (to, url) => {
      await mail.invite(to, url);
      submitted = true;
    },
    process.env.VERCEL_ENV === 'production',
  );
  console.log(submitted ? 'First administrator invitation submitted to the configured email provider.' :
    'Skipped existing invitation or administrator.');
} finally {
  await db.onModuleDestroy();
}
