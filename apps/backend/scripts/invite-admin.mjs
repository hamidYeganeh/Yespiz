import 'reflect-metadata';
import { Database } from '../dist/database.js';
import { OtpMail } from '../dist/features/identity/otp-mail.js';
import { inviteFirst } from '../dist/features/identity/first-admin.js';

const db = new Database();
const mail = new OtpMail();
try {
  await inviteFirst(
    db,
    process.env.FIRST_ADMIN_EMAIL,
    process.env.ADMIN_ORIGIN,
    (to, url) => mail.invite(to, url),
  );
  console.log('First administrator invitation submitted to the configured email provider.');
} finally {
  await db.onModuleDestroy();
}
