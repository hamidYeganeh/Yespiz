# وضعیت آغاز اجرای Yespiz

بررسی با Node.js 24.18.0 و npm 12.2.1 در ویندوز انجام شد. دستورهای هر ردیف را از داخل همان پوشه اجرا کنید. در ریشه AGENTS.md و package-lock.json وجود دارند. بستهٔ محلی turbo در ریشه نصب نبود و تنظیمات و دستورهای آن تغییر نکردند. پوشه‌های application و backend هر کدام مخزن Git مستقل دارند. frontend و yesride در پوشهٔ خود .git ندارند. هیچ مخزن یا قفلی حذف نشد.

| مسیر | راهنما و نصب | اجرا و بررسی اولیه |
|---|---|---|
| apps/application | README.md و AGENTS.md و package-lock.json، نصب محلی با npm ci --workspaces=false --legacy-peer-deps --ignore-scripts | npm run dev روی 7031، npm run check-types موفق، npm run build برای خروجی اپ، npm run build:web برای وب |
| apps/backend | README.md و AGENTS.md و package-lock.json، وابستگی‌های محلی نصب شده‌اند. برای نصب مجدد npm ci --workspaces=false --legacy-peer-deps | npm run db:migrate سپس npm run start:dev روی 7030، npm run build و npm run test و npm run test:e2e برای بررسی. تست با PGlite و ایمیل جایگزین اجرا شد. موتور Docker در دسترس نبود. |
| apps/frontend | README.md و package-lock.json، در بررسی اولیه node_modules موجود نبود | npm ci --workspaces=false سپس npm run dev -- --port 7032 و npm run build. پس از نصب وابستگی‌های peer ساخت موفق شد. |
| apps/yesride | README.md، بدون قفل محلی و بدون node_modules در بررسی اولیه | پس از نصب مستقل و ساخت package-lock.json با npm install --workspaces=false، اکنون npm ci --workspaces=false و سپس npm run dev -- -p 7033 و npm run build. ساخت تولیدی موفق شد. |

برای اجرای واقعی، MIGRATION_DATABASE_URL را برای مهاجرت و DATABASE_URL را برای برنامه به پایگاه توسعه وصل کنید. OTP_SECRET با حداقل ۳۲ نویسه، SMTP_URL و SMTP_FROM را در محیط بک‌اند تنظیم کنید. در مرورگر توسعه، نشانی پیش‌فرض API برابر http://localhost:7030/api/v1 است. برای تغییر نشانی از NEXT_PUBLIC_YESPIZ_API_URL و برای مبدأهای مجاز از WEB_ORIGINS با جداکنندهٔ ویرگول استفاده کنید. در تولید از HTTPS و مسیر هم‌مبدأ /api/v1 استفاده کنید. آزمون محلی ارسال واقعی ایمیل یا اجرای بومی موبایل را تأیید نمی‌کند.
