# Yespiz | قرارداد سرویس‌ها بر اساس رابط کاربری

> آخرین وضعیت اجرا و دستورها در [گزارش نسخهٔ ۴۶](STATUS.fa.md) و [راهنمای Vercel](VERCEL.fa.md) است. بخش‌های قبلی این سند سابقهٔ طراحی و پیاده‌سازی هستند. تصمیم‌های جدید پرداخت و تخصیص در گزارش نسخه و قرارداد JSON اولویت دارند.


[OpenAPI 3.1](Yespiz.openapi.json) · [پرامپت](Yespiz.prompt.json) · [چک‌لیست](checklist.fa.html) · [راهنمای محصول](README.fa.md)

این سند طراحی است. در این نسخه ۲۲۶ عملیات با روش HTTP و مسیر کامل، در ۲۹ بخش ثبت شده است. این تعداد مربوط به کل برنامه، پنل‌ها و مراحل بعدی است. [وضعیت پیاده‌سازی](implementation.fa.md) جداگانه ثبت شده است.

## ۱. مسیر هر کاربر

| محیط | مسیر صفحه | ریشهٔ API | دسترسی |
| --- | --- | --- | --- |
| اپ و وب مشتری در `apps/application` | `/auth`، `/profile`، `/payment` و `/orders` | `/api/v1/account/auth`، `/api/v1/account`، `/api/v1/checkout` و `/api/v1/orders` | مهمان منو و سبد دارد. سفارش نیاز به ورود دارد. |
| پنل رستوران در `apps/frontend` | `/business` | `/api/v1/business/account/auth` و `/api/v1/business` | ورود ایمیلی. متقاضی عادی صفحهٔ تقاضا را می‌بیند. مدیریت منابع فقط در دامنهٔ مجاز است. |
| پنل ادمین در `apps/frontend` | `/admin` | `/api/v1/admin/account/auth` و `/api/v1/admin/resources` | ورود ایمیلی و مجوز ادمین. صفحهٔ ابزار دمو در اپ مشتری جایگزین این پنل نیست. |
| اپ پیک در `apps/yesride` | ورود و ثبت‌نام YesRide | `/api/v1/courier/auth` و `/api/v1/courier` | موبایل تأییدشده برای شروع. نقش تأییدشده و عضویت فعال در رستوران برای کار. |

تمام مسیرها پیشوند کامل دارند. از افزودن دوبارهٔ `/api` در تنظیمات Axios قالب جلوگیری کنید. نام API پیک `courier` و شناسهٔ نقش `RIDER` است. مثال‌های اولیهٔ کاربر الگوی نام‌گذاری بودند. ثبت‌نام عمومی مدیر در قرارداد نیست.

## ۲. تصمیم‌های نهایی و ترتیب کار

1. بازدید منو و سبد مهمان مجاز است. پیش از سفارش تأیید هویت و بازیابی سبد و آدرس در همان مقصد انجام شود. از ساخت دو آدرس هنگام ثبت‌نام تازه جلوگیری کن.

2. در apps/frontend مسیر /business را حتی برای حساب عادی پس از ورود ایمیلی به نمایش فرم یا وضعیت درخواست هدایت کن. GET /api/v1/account/roles برای خواندن و POST همان مسیر فقط برای درخواست BUSINESS است. PENDING مجوز پنل نمی‌دهد. اگر رد شد دلیل و امکان ارسال اصلاحیه را بده. APPROVED فقط نقش ایجاد می‌کند. با اولین ورود مجاز، حساب بدون رستوران به ثبت رستوران می‌رسد.

3. صاحب نقش، رستوران را در /business ثبت و مستقل برای بررسی می‌فرستد. ادمین نیز می‌تواند رستوران بسازد و مالک واجد شرایط تعیین کند. رستوران تا تأیید جداگانه و پیوند شعبه با منطقهٔ دستی فعال، سفارش نمی‌گیرد. تأیید رستوران یا نقش هیچ محدوده‌ای را باز نمی‌کند.

4. پیک در YesRide با موبایل تأییدشدهٔ خود ثبت‌نام می‌کند. نشست اولیه فقط برای تکمیل و پیگیری درخواست است. ادمین در /admin آن را جداگانه بررسی می‌کند. بعد از تأیید، چند رستوران مجاز می‌توانند هرکدام دعوت مستقلی برای ناوگان خود بفرستند. نقش تنها مجوز انجام مأموریت نیست. مشخصات فرد و وسیله در اپ پیک، شعب و رابطه در /business تکمیل می‌شوند. شروع درخواست پیوند از بیزینس است.

5. در apps/frontend مسیر /admin برای ادمین ایمیلی مجاز است. درخواست‌های بیزینس، بررسی رستوران و درخواست پیک سه صف مستقل‌اند. اعطای مستقیم نقش به کاربر موجود با دلیل و ثبت عامل ممکن است. اعطای مستقیم RIDER از طرف ادمین به عنوان تأیید دستی شخص ثبت شود. این مسیر عضویت ناوگان نمی‌سازد. از نمونه‌های قالب URL، ثبت‌نام عمومی مدیر استنباط نکن.

6. یک userId با نقش‌های هم‌زمان. داده‌های احراز تأییدشده باید به همان مالک متصل شوند. نقش و دامنه فقط از سرور. لغو همکاری در یک رستوران به رستوران دیگر یا خرید مشتری سرایت نکند. APIهای business پیش از اعطای نقش به احراز و صفحهٔ access محدودند. دسترسی مستقیم به منابع باید جدا از مسیریابی UI رد شود.

### وقتی کاربر /business را باز می‌کند

| وضعیت | نمایش و رفتار |
| --- | --- |
| بدون نشست | ورود با ایمیل و بازگشت به همین مسیر. نداشتن نقش نباید متقاضی را در حلقهٔ ورود بیندازد. |
| `APPLY` | نام و ایمیل حساب فقط خواندنی‌اند. فرم درخواست به `POST /api/v1/account/roles` می‌رود. |
| `PENDING` | پیگیری درخواست خود. ایجاد رستوران یا خواندن سفارش‌های پنل ممنوع است. |
| `REJECTED` | دلیل رد و امکان ارسال درخواست اصلاح‌شده با حفظ سابقه |
| `REGISTER_RESTAURANT` | نقش فعال است. فرم ثبت رستوران برای همین حساب باز می‌شود. |
| `MANAGE_RESTAURANTS` | فهرست رستوران‌ها و وضعیت تأیید هرکدام. برای رستوران تأییدنشده فقط تکمیل یا پیگیری مجاز است. |
| `SUSPENDED` | توقف دسترسی این نقش. سایر نقش‌ها طبق مجوز مستقل کار می‌کنند. |

### چهار تصمیم مستقل

| تصمیم | اثر مجاز | چیزی که هنوز مجاز نیست |
| --- | --- | --- |
| تأیید درخواست BUSINESS یا اعطای مستقیم | افزودن نقش به userId فعلی و دسترسی به ثبت رستوران | ساخت خودکار رستوران یا گرفتن سفارش |
| تأیید پروندهٔ مستقل رستوران | مجازشدن رستوران برای عملیات با رعایت قواعد شعبه | فعال‌سازی خودکار منطقه یا دریافت سفارش در محدودهٔ خاموش |
| تأیید درخواست پیک یا اعطای مستقیم RIDER | پیک پس از تکمیل پروفایل می‌تواند دعوت دریافت کند | گرفتن سفارش در رستوران فاقد همکاری معتبر |
| تکمیل همکاری ناوگان | فعالیت در شعب مجاز همان رستوران و شیفت فعال | دیدن دادهٔ رستوران دیگر یا همپوشانی شیفت‌ها |

**نمونهٔ چندنقشی** یک نفر با حساب C1 ابتدا مشتری است، از /business نقش می‌گیرد و سپس در YesRide با موبایل متصل به C1 ثبت‌نام و تأیید می‌شود. اگر رستوران الف و ب هر دو او را دعوت کنند، نتیجهٔ هر دعوت فقط روی همان رابطه اثر دارد. هنگام قطع همکاری با الف، سفارش‌های شخصی، نقش بیزینس و همکاری ب همچنان معتبرند.

### جزئیات پیشنهادی برای بخش‌هایی که هنوز UI نهایی ندارند

- فیلدهای فرم‌های ساخته‌نشده پیش‌نویس‌اند. در درخواست بیزینس نام و ایمیل از حساب و تماس و توضیح اختیاری‌اند. فرم مجزای ثبت رستوران بعد از تأیید نقش است.
- پیشنهاد طراحی برای ناوگان، جست‌وجو با کد اشتراکی پیک، تأیید یا رد دعوت توسط پیک داخل YesRide و ثبت شعب مجاز برای هر رابطه است. دعوت به‌تنهایی مجوز مأموریت نمی‌دهد.
- برای موبایل پیک، پیامک شش‌رقمی پیشنهاد است. با شمارهٔ مشترک یا اثبات‌نشده حساب‌ها را حدسی ادغام نکن.

### ورود در هر کانال

- مشتری با `account/auth/continue` مسیر رمز یا تأیید کد را انتخاب می‌کند. در ورود بدون رمز یا ثبت‌نام، `otp` سپس `otp/confirm` اجرا می‌شود. عضو موجود نشست می‌گیرد و برای کاربر تازه تأیید ایمیل فقط مجوز تکمیل `sign-up` است.
- در قالب پنل، ورودی‌های ورود email و password هستند. کد شش‌رقمی از طریق `otp/confirm` تأیید می‌شود. برای ادمین، چالش بعد از ورود رمز اجباری است. برای متقاضی بیزینس فاقد رمز، کد ایمیلی یا نشست معتبر همان حساب ورود به فرم درخواست را ممکن می‌کند.
- برای پیک، مسیر پیشنهادی `courier/auth/otp` سپس `courier/auth/otp/confirm` سپس `courier/auth/sign-in` است. در وضعیت APPLY، پیک با نشست محدود خود `courier/auth/sign-up` را می‌فرستد. پاسخ PENDING تا تأیید ادمین مجوز ناوگان نمی‌دهد. چنانچه شمارهٔ موبایل هنوز به حساب شخص وصل نشده باشد، قبل از ساخت هویت جدید امکان اتصال از `account/phone/otp` و تأیید آن در نشست همان حساب وجود دارد.
- برای هر سه مورد، مسیر کامل در جدول پایین با `/api/v1` آغاز می‌شود. کد و مجوز محدود به حساب، کانال، هدف و مهلت معتبر گره بخورند.

## ۳. نام فیلدهای فرم و بدنه

ستون اجباری مربوط به درخواست HTTP است. مقادیر فنی مانند `verificationToken` و `quoteId` از پاسخ قبلی می‌آیند. هیچ فیلد تایپی برای آن‌ها اضافه نمی‌شود. انواع، قواعد شرطی، حدها، آرایه‌ها، نمونه‌های معتبر و خروجی کامل داخل `components.schemas` در [فایل OpenAPI](Yespiz.openapi.json) هستند.

| مدل | فیلدهای لازم | اختیاری یا مشروط |
| --- | --- | --- |
| `EmailStep` | `email` | — |
| `OtpRequest` | `email`، `purpose` | — |
| `OtpConfirm` | `challengeId`، `email`، `otp` | — |
| `SignUp` | `email`، `verificationToken`، `name`، `street`، `point` | `phone` |
| `Login` | `email`، `password` | — |
| `NewPassword` | `verificationToken`، `password` | — |
| `ProfileInput` | `name`، `birth`، `gender` | `photo` |
| `AddressInput` | `name`، `line`، `point` | `unit`، `city`، `region`، `postalCode`، `country`، `deliveryNotes` |
| `Sounds` | `general`، `sound`، `vibrate`، `special`، `discount`، `payments`، `cashback`، `updates`، `service`، `tips` | — |
| `MenuFilter` | — | `query`، `sort`، `taste`، `promo`، `cuisines`، `addressId` |
| `RecipeRule` | `key`، `remove`، `less`، `max`، `cents` | — |
| `ConfiguredInput` | `id`، `quantity`، `toppings`، `removed` | `size`، `changes` |
| `QuoteInput` | `items`، `configuredItems`، `addressId`، `paymentMethod` | `scheduledAt`، `code`، `matchRequestId` |
| `PlaceOrder` | `quoteId` | — |
| `CancelInput` | `reason` | `note` |
| `OrderReview` | `rating`، `text` | — |
| `MessageInput` | `text`، `kind` | `file` |
| `ApplyBusiness` | `role` | `phone`، `note` |
| `Approve` | `expectedVersion` | `reason` |
| `Grant` | `role`، `reason` | — |
| `RestaurantInput` | `name`، `cityId`، `line`، `point`، `phone` | `postalCode`، `deliveryNotes` |
| `CourierApplicationInput` | `name`، `vehicleType` | `model`، `plate`، `photo`، `note` |
| `InviteCourier` | `courierId`، `branchIds` | `note` |
| `RiderAssignment` | `branchIds`، `expectedVersion` | — |

- **ورود مشتری** یک ایمیل در مرحلهٔ اول. حساب دارای رمز، انتخاب رمز یا کد دارد. کاربر جدید پس از کد، فرم مشخصات و آدرس را می‌بیند. شماره تلفن اختیاری است. مقادیر خالی شماره ارسال نشوند. رمز تازه حداقل هشت کاراکتر شامل حرف بزرگ، کوچک انگلیسی و رقم است. تطبیق تکرار رمز در خود فرم است.
- **آدرس** `street` در ثبت‌نام شامل خیابان و پلاک است. در دفترچه به `line` تبدیل می‌شود. `name` در عضویت نام شخص و در دفترچه عنوان نشانی است. `point` شامل `lat` و `lng` است. واحد و یادداشت اختیاری‌اند. الزام جداگانهٔ پلاک، طبقه یا ورودی به UI فعلی اضافه نشود.
- **سبد** صفر به معنای حذف سطر است. در انتقال سبد فقط سطر مثبت تا ۲۰ واحد و حداکثر ۵۰ سطر تجمیعی ارسال می‌شود. نام، کلید نمایشی و مبلغ نهایی را از ورودی محلی قبول نکنید. حفظ `toppings` و `removed` برای نمایش به معنای محاسبهٔ دوبارهٔ `changes` نیست.
- **پول** API اعداد صحیح واحد خرد برمی‌گرداند. `LiveItem.price`، `ConfiguredLine.unitPrice` و `Rule.cents` در اپ همین واحد را مصرف می‌کنند. برای `StoredOrder.total` و `Receipt` و قیمت پایهٔ پیتزای قدیمی تبدیل به واحد اصلی لازم است. در وین ۱۹۷۵ به ۱۹٫۷۵ یورو نمایش داده می‌شود. نام کارت یا چهار رقم آخر، کلید پرداخت نیست.
- **مقادیر محلی** وضعیت باز و بسته بودن شیت، تایمر انیمیشن، تم، تاریخچهٔ جست‌وجو، تأیید تکرار رمز، انتخاب مخاطب تلفن و فایل صوتی جست‌وجوی محلی فیلد ذخیره‌سازی سرور نیستند. پیام صوتی گفتگوی پشتیبانی جزو ضمیمه‌های انتخاب‌شدهٔ کاربر است.
- **مجوزها** endpoint عمومی فقط دادهٔ عمومی یا یک چالش محدود ارائه می‌دهد. مسیرهای onboarding فقط روی پروندهٔ خود کار می‌کنند. `member`، `admin:scoped`، `business:scoped` و `rider:active-restaurant` حداقل مجوز هستند. برای هر شیء مالکیت، دامنه و وضعیت مستقل بررسی می‌شود.

## ۴. فهرست عملیات و ردیابی به کد

★ یعنی ارسال هدر `Idempotency-Key` لازم است. برای مسیرهای فایل از `multipart/form-data` استفاده کنید. نتیجهٔ موفق HTTP همیشه به معنای تأیید نقش، تحویل یا پرداخت نیست. ۴۰۱ برای نبود نشست معتبر، ۴۰۳ برای نداشتن مجوز، ۴۰۹ برای تعارض نسخه یا درخواست تکراری ناسازگار، ۴۲۲ برای فیلد نامعتبر، ۴۲۹ برای محدودیت تلاش و ۵۰۳ برای عدم دسترسی موقت استفاده می‌شود.

### 1 · ادامه با ایمیل، ورود و عضویت

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

مرحلهٔ اول email است. حساب دارای رمز به فرم password یا گزینهٔ ورود با کد می‌رود. حساب جدید یا فاقد رمز به ارسال OTP می‌رود. پس از تأیید برای عضو موجود نشست و برای کاربر تازه مجوز محدود ثبت‌نام صادر کن. ایمیل تأییدشده باید با ثبت‌نام یکی باشد. درخواست دوباره کد قبلی را باطل کند. purpose و challengeId و verificationToken مقادیر فنی‌اند. در مرحلهٔ پایانی name، street و point اجباری و phone اختیاری است. تلفن خالی را حذف و قبل از ارسال فاصله، پرانتز و خط تیره را حذف کن. کد پنج‌رقمی با صفر ابتدایی هم رشته است. street به line اولین آدرس و نام پیش‌فرض به Home یا Zuhause تبدیل می‌شود. در صفحهٔ امنیت پس از تأیید کد، رمز تعیین یا تغییر می‌کند. confirm تنها در فرم کنترل می‌شود. ورود Google و Apple در دمو صوری است و باید از فراهم‌کنندهٔ فعال پیروی کند. ادامه با ایمیل نباید جزئیات پروفایل را افشا کند. فقط مرحلهٔ بعدی و محدودیت تلاش‌ها به رابط برگردد.

**فایل‌های مرجع** `apps/application/src/app/auth/auth-flow.tsx`، `apps/application/src/app/auth/actions.ts`، `apps/application/src/app/auth/OneTimeCode.tsx`، `apps/application/src/app/auth/password-step.tsx`، `apps/application/src/app/profile/security.tsx`، `apps/application/src/app/components/guest-session.tsx`، `apps/application/src/lib/app-entry.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/account/auth/continue` | تعیین مرحلهٔ بعدی ایمیل | `EmailStep` | `NextStep` | `public` |
| `POST /api/v1/account/auth/otp` | ارسال یا ارسال مجدد کد ایمیل | `OtpRequest` | `Challenge` | `public` |
| `POST /api/v1/account/auth/otp/confirm` | تأیید کد پنج‌رقمی | `OtpConfirm` | `OtpResult` | `public` |
| `POST /api/v1/account/auth/sign-in` | ورود با رمز | `Login` | `Session` | `public` |
| `POST /api/v1/account/auth/sign-up` | ایجاد عضو با آدرس اولیه پس از تأیید ایمیل | `SignUp` ★ | `Session` | `public` |
| `POST /api/v1/account/auth/password/reset` | بازیابی رمز با مدرک تأیید بازیابی | `NewPassword` | `Acknowledged` | `public` |
| `POST /api/v1/account/auth/social` | تبادل کد ورود اجتماعی | `Provider` | `OtpResult` | `public` |
| `GET /api/v1/account/auth/providers` | فهرست روش‌های ورود اجتماعی فعال | — | `AuthOptions` | `public` |
| `PUT /api/v1/account/auth/password` | تنظیم یا تغییر رمز تأییدشده | `NewPassword` | `Acknowledged` | `member` |
| `POST /api/v1/account/auth/refresh` | تمدید نشست معتبر | — | `Session` | `refresh-session` |
| `POST /api/v1/account/auth/sign-out` | خروج و پایان نشست | — | `Acknowledged` | `member` |
| `POST /api/v1/account/auth/sign-out-all` | خروج از همهٔ دستگاه‌ها | — | `Acknowledged` | `member` |

### 2 · بازگشت مهمان به سبد پس از ورود

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

ذخیرهٔ پیش‌نویس مهمان پیش از تغییر حالت عضو. بعد از ورود مقصد را در حساب تطبیق بده یا به تأیید کاربر ایجاد کن. برای عضو تازه آدرس ثبت‌نام را دوباره ایجاد نکن. ادغام سبد فقط یک بار انجام شود. لغو ورود یا خطای اعتبارسنجی پیش‌نویس را از بین نبرد. پاک‌کردن پیش‌نویس بعد از موفقیت احراز و ذخیره و تأیید صورت گیرد. آدرس مهمان از همان فرم نام و خط آدرس و پین می‌آید. اگر آدرسی انتخاب نشده باشد ابتدا انتخاب مقصد را درخواست کن.

**فایل‌های مرجع** `apps/application/src/app/components/guest-session.tsx`، `apps/application/src/lib/app-entry.ts`، `apps/application/src/lib/sign-in-return.ts`، `apps/application/src/app/payment/cart.ts`، `apps/application/src/app/payment/payment-flow.tsx`، `apps/application/src/app/profile/use-addresses.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/account/basket/merge` | بازیابی سبد و مقصد مهمان در حساب واردشده | `GuestMerge` ★ | `MergeResult` | `member` |

### 3 · پروفایل، تصویر و تاریخ تولد

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

در اپ متصل email فقط خواندنی است. تلفن در ثبت‌نام اختیاری و در ویرایش پروفایل فعلی غایب است. birth تاریخ محلی YYYY-MM-DD یا رشتهٔ خالی است. photo پس از برش به رشتهٔ قابل نمایش برگردد. برای مقدار تازه، بازه از 1900-01-01 تا امروز محلی است. تاریخ قدیمی ذخیره‌شده مثل خود DatePicker قابل حفظ است.

**فایل‌های مرجع** `apps/application/src/app/profile/account.tsx`، `apps/application/src/app/profile/account-pickers.tsx`، `apps/application/src/app/profile/profile-data.ts`، `apps/application/src/components/ui/photo-crop.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/profile` | نمایش حساب | — | `Account` | `member` |
| `PUT /api/v1/account/profile` | ثبت اطلاعات فرم ویرایش | `ProfileInput` | `Account` | `member` |
| `POST /api/v1/account/profile/photo` | بارگذاری تصویر برش‌خورده | `PhotoUpload` (فایل) | `Photo` | `member` |

### 4 · دفترچهٔ آدرس، خانه و انتخاب مقصد

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

نام آدرس، line و point در ذخیره لازم‌اند. شهر و کدپستی و چهار فیلد بازشونده اختیاری‌اند. در حذف آدرس منتخب، مثل UI اولین گزینهٔ باقی‌مانده را انتخاب کن. بدون آدرس، انتخاب تازه لازم است. بررسی مقصد جدید پیش از ایجاد حساب ممکن است. سرور بر اساس پین و آدرس دربارهٔ پوشش تصمیم می‌گیرد.

**فایل‌های مرجع** `apps/application/src/app/profile/address-payment.tsx`، `apps/application/src/app/profile/use-addresses.ts`، `apps/application/src/app/home-addresses.tsx`، `apps/application/src/app/profile/address-pin.tsx`، `apps/application/src/app/profile/delivery-area.ts`، `apps/application/src/app/payment/payment-flow.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/resources/locations/serviceability` | بررسی پوشش با پین پیش از ثبت یا خرید | `DeliveryCheck` | `Serviceability` | `public` |
| `GET /api/v1/account/addresses` | دفترچه و آدرس منتخب | — | `AddressBook` | `member` |
| `POST /api/v1/account/addresses` | افزودن آدرس | `AddressInput` | `Address` | `member` |
| `PUT /api/v1/account/addresses/{addressId}` | ویرایش آدرس | `AddressInput` | `Address` | `member` |
| `DELETE /api/v1/account/addresses/{addressId}` | حذف آدرس | — | `AddressBook` | `member` |
| `PUT /api/v1/account/preferences/delivery-address` | انتخاب مقصد در خانه یا پرداخت | `SelectedAddress` | `AddressBook` | `member` |

### 5 · تنظیمات صدا و زبان

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

ده کلید را دقیقاً حفظ کن. برای مهمان تنظیمات محلی است. تغییر تم دستگاه و پخش پیش‌نمایش صدا نیاز به درخواست شبکه ندارد.

**فایل‌های مرجع** `apps/application/src/app/profile/preferences.tsx`، `apps/application/src/app/profile/language-picker.tsx`، `apps/application/src/shared/i18n/locales.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/preferences/sounds` | خواندن تنظیمات صدا و اعلان | — | `Sounds` | `member` |
| `PUT /api/v1/account/preferences/sounds` | ذخیرهٔ تنظیمات صدا و اعلان | `Sounds` | `Sounds` | `member` |
| `GET /api/v1/account/preferences/language` | خواندن تنظیمات زبان | — | `Language` | `member` |
| `PUT /api/v1/account/preferences/language` | ذخیرهٔ تنظیمات زبان | `Language` | `Language` | `member` |

### 6 · خانه، منو، جست‌وجو، فیلتر و جزئیات

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

حفظ LiveItem و دادهٔ عکس‌ها، پیشنهاد و نوشیدنی‌ها. در فهرست beverages شامل soft، water و beer است. sort و taste و cuisines از UI می‌آیند. تبدیل ratingCount به ratings برای جزئیات و starCounts به ترتیب از پنج تا یک. تبدیل price و originalPrice از واحد خرد فقط در نمایش پیتزای دمو. صدای جست‌وجو، موقعیت اسکرول و تاریخچهٔ جست‌وجوی محلی به سرور ارسال نشوند.

**فایل‌های مرجع** `apps/application/src/app/home-feed.tsx`، `apps/application/src/app/home-featured.tsx`، `apps/application/src/app/menu/menu-browser.tsx`، `apps/application/src/app/menu/menu-filters.ts`، `apps/application/src/app/menu/menu-session.ts`، `apps/application/src/app/menu/live-catalog.ts`، `apps/application/src/shared/base-menu.ts`، `apps/application/src/app/menu/[id]/dish-detail.tsx`، `apps/application/src/app/menu/[id]/reviews/reviews-screen.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/menu/items` | فهرست قابل جست‌وجو و فیلتر | query `MenuFilter` | `Menu` | `public` |
| `GET /api/v1/menu/items/{itemId}` | جزئیات پیتزا یا نوشیدنی | — | `MenuItem` | `public` |
| `GET /api/v1/menu/items/{itemId}/reviews` | امتیاز و نظر محصول | — | `DishReviews` | `public` |

### 7 · سفارشی‌سازی و قواعد دستور

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

Recipes یک دیکشنری با کلید شناسهٔ پیتزا است. changes با کلید ماده و مقادیر ۲- حذف، ۱- نصف، صفر معمولی، ۱ تا ۳ اضافه است. remove، less و max را برای هر قلم اعمال کن. هزینهٔ اضافی برای مقادیر مثبت است. pizzaDough تغییرپذیر نیست.

**فایل‌های مرجع** `apps/application/src/shared/recipe-rules.ts`، `apps/application/src/shared/use-recipes.ts`، `apps/application/src/app/menu/[id]/customize.tsx`، `apps/application/src/app/payment/line-options.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/menu/recipes` | قواعد و قیمت مواد سفارشی | — | `Recipes` | `public` |

### 8 · علاقه‌مندی‌ها و پیشنهادها

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

علاقه‌مندی مهمان محلی است. فهرست تیکت، جزئیات، کپی کد و رفتن به محصول یا پرداخت را پوشش بده. کد، مبلغ و نظر نمایشی را به دادهٔ زنده تبدیل نکن. تخفیف قطعی را سرور در quote حساب می‌کند.

**فایل‌های مرجع** `apps/application/src/app/menu/use-saved-dish.ts`، `apps/application/src/app/profile/favorites.tsx`، `apps/application/src/app/profile/offers/tickets.ts`، `apps/application/src/app/profile/offers/select-offer.tsx`، `apps/application/src/app/payment/discount.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/favorites` | محصولات ذخیره‌شده | — | `SavedDishes` | `member` |
| `PUT /api/v1/account/favorites/{itemId}` | ذخیرهٔ محصول | — | `SavedDishes` | `member` |
| `DELETE /api/v1/account/favorites/{itemId}` | حذف از علاقه‌مندی | — | `SavedDishes` | `member` |
| `GET /api/v1/offers` | تیکت‌های منو و سبد | — | `Ticket[]` | `public` |
| `GET /api/v1/offers/{offerId}` | جزئیات پیشنهاد | — | `Ticket` | `public` |

### 9 · سبد ساده و سفارشی

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

سبد ساده نقشهٔ id به quantity است. مقدار صفر سطر را حذف می‌کند. در ارسال سطر صفر حذف شود. سبد سفارشی با id، size و changes یا جفت toppings و removed ادغام می‌شود. کلید، عنوان و ارزش فقط از نسخهٔ معتبر سرور برگردند. سقف مجموع سطرها ۵۰ و تعداد هر سطر پس از ادغام ۲۰ است. سبد مهمان تا تصمیم خرید محلی است. منو و سبد مهمان باز بمانند. قبل از ثبت نهایی، ورود الزامی است. پس از ورود نشانی و سبد مهمان را با تأیید کاربر بازیابی و با همان قواعد ادغام کن. اگر اقلام تعارض دارند، هیچ قلمی را بی‌اطلاع کاربر حذف نکن.

**فایل‌های مرجع** `apps/application/src/app/payment/cart.ts`، `apps/application/src/app/payment/basket-bar.tsx`، `apps/application/src/app/payment/line-options.ts`، `apps/application/src/lib/basket-limits.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/basket` | دریافت سبد عضو | — | `Basket` | `member` |
| `PUT /api/v1/account/basket` | به‌روزرسانی سبد و کنترل قواعد | `BasketInput` | `Basket` | `member` |
| `DELETE /api/v1/account/basket` | خالی‌کردن سبد عضو | — | `Basket` | `member` |

### 10 · تأیید قیمت، زمان، پیشنهاد و رسید

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

آدرس منتخب به addressId نگاشت می‌شود. زمان فوری با حذف scheduledAt و کد خالی با حذف code ارسال می‌شود. واچر روی quote تعیین می‌شود. paymentMethod کلید روش یا شناسهٔ کارت است. quoteId و matchRequestId فنی‌اند. کاربر فقط روی تأیید نهایی سفارش ایجاد می‌کند. مبلغ رسید از واحد خرد در نمایش تبدیل شود و date به Date تبدیل شود. وضعیت نامعلوم رسید موفق ندارد. پیش از درخواست quote قطعی و رزرو فروشنده، مهمان به ورود و سپس به همان مرحلهٔ پرداخت برگردد. کلید پرداخت یا رزرو پیش از ورود معتبر نیست.

**فایل‌های مرجع** `apps/application/src/app/payment/payment-flow.tsx`، `apps/application/src/app/payment/checkout-sheets.tsx`، `apps/application/src/app/payment/discount.ts`، `apps/application/src/app/payment/sides.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/checkout/match-requests` | رزرو پیش از پیشنهاد قطعی در مدل فروشندهٔ مستقل | `MatchInput` ★ | `Match` | `member` |
| `GET /api/v1/checkout/match-requests/{matchRequestId}` | بررسی وضعیت رزرو | — | `Match` | `member` |
| `POST /api/v1/checkout/quotes` | محاسبه یا بازبینی قیمت و کد تخفیف | `QuoteInput` | `Quote` | `member` |
| `POST /api/v1/orders` | ثبت قطعی بر اساس قیمت تأییدشده | `PlaceOrder` ★ | `Order` | `member` |
| `POST /api/v1/orders/{reference}/payments` | ادامهٔ پرداخت همان سفارش | — ★ | `PaymentResult` | `member` |
| `GET /api/v1/orders/{reference}/payments` | بازیابی وضعیت و رسید واقعی | — | `PaymentResult` | `member` |

### 11 · روش پرداخت و افزودن کارت

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

ورودی‌های number، expiry و cvv مستقیماً در مؤلفهٔ ارائه‌دهنده پردازش شوند. Yespiz فقط paymentMethodId دریافت می‌کند. برای نمایش از lastFour و برای انتخاب از id استفاده کن. نام کیف پول از گزینه‌های فعال و قابل استفادهٔ دستگاه بیاید.

**فایل‌های مرجع** `apps/application/src/app/profile/address-payment.tsx`، `apps/application/src/components/ui/card-sheet.tsx`، `apps/application/src/app/payment/payment-flow.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/payment-methods` | روش‌ها و کارت‌های قابل نمایش | — | `Methods` | `member` |
| `POST /api/v1/account/payment-methods/cards` | افزودن شناسهٔ کارت تأییدشده | `CardToken` | `Methods` | `member` |

### 12 · فهرست، سفارش مجدد، پیگیری و مشخصات پیک

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

همیشه reference کامل را بفرست. orderNumber فقط برای نمایش است. status برای تب فهرست، journey برای پیشرفت و stage برای وضعیت جزئی است. زمان و پیک دمو حذف شوند. تماس مجاز و مکان فقط در مرحلهٔ مناسب، و لغو با status نمایش داده شود. سفارش مجدد از همان اقلام به سبد و قیمت روز می‌رود.

**فایل‌های مرجع** `apps/application/src/app/orders/order-data.ts`، `apps/application/src/app/orders/use-order.ts`، `apps/application/src/app/orders/orders-feed.tsx`، `apps/application/src/app/orders/order-href.ts`، `apps/application/src/app/orders/[orderId]/tracking.tsx`، `apps/application/src/app/orders/[orderId]/delivery-map.tsx`، `apps/application/src/shared/order-status.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/orders` | فهرست سفارش‌ها | query `OrderFilter` | `Order[]` | `member` |
| `GET /api/v1/orders/{reference}` | جزئیات سفارش | — | `Order` | `member` |
| `GET /api/v1/orders/{reference}/tracking` | رهگیری و سابقه | — | `Tracking` | `member` |

### 13 · لغو سفارش و ثبت یا ویرایش نظر

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

در لغو فقط other به توضیح غیرخالی نیاز دارد. مجازبودن لغو روی سرور کنترل شود. نظر بعد از تکمیل برای همان سفارش قابل ویرایش است و بدون متن با رشتهٔ خالی ارسال می‌شود. امتیاز سفارش را خودکار به نظر محصول تبدیل نکن.

**فایل‌های مرجع** `apps/application/src/app/orders/[orderId]/cancel/cancel-order.tsx`، `apps/application/src/app/orders/review/review-form.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/orders/{reference}/cancel` | درخواست لغو با علت | `CancelInput` ★ | `Order` | `member` |
| `GET /api/v1/orders/{reference}/review` | نظر فعلی سفارش | — | `OrderReview` | `member` |
| `PUT /api/v1/orders/{reference}/review` | ثبت یا ویرایش یک نظر | `OrderReview` | `OrderReview` | `member` |

### 14 · اعلان‌ها و وضعیت خواندن

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

tab یکی از all و orders و account است. updateهای general در all قرار می‌گیرند. برای تکرار نوع اعلان، id شناسهٔ نمونه و eventKey کلید متن ترجمه است. رویدادهای یک سفارش با reference گروه شوند. هنگام ورود به جزئیات fresh به false تغییر کند.

**فایل‌های مرجع** `apps/application/src/app/notifications/notifications.tsx`، `apps/application/src/app/notifications/notification-data.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/notifications` | اعلان‌های کاربر | query `NoticeFilter` | `Notice[]` | `member` |
| `GET /api/v1/account/notifications/{notificationId}` | نمایش اعلان | — | `Notice` | `member` |
| `PUT /api/v1/account/notifications/{notificationId}/read` | علامت خوانده‌شده | — | `Notice` | `member` |

### 15 · گفتگو، ضمیمه و دعوت

رابط فعلی اپ مشتری. نام و حدهای قابل مشاهده از منبع، لایهٔ API و شناسه‌های فنی طراحی جدیدند.

پیام صوتی، تصویر، ویدئو و فایل با multipart ارسال شوند. برای ارسال متن، kind و text کافی است. فایل با URL کنترل‌شده برگردد. time روی دستگاه به ساعت محلی تبدیل شود. سؤال‌های متداول ترجمهٔ محلی‌اند. QR و اشتراک کد و SMS از خود دستگاه انجام می‌شوند. دفترچهٔ مخاطب بارگذاری نشود.

**فایل‌های مرجع** `apps/application/src/app/profile/help.tsx`، `apps/application/src/app/profile/help/chat/page.tsx`، `apps/application/src/app/profile/friends.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/invitations/code` | دریافت کد دعوت برای QR و اشتراک | — | `Invitation` | `member` |
| `GET /api/v1/support/chat/messages` | پیام‌های گفتگوی پشتیبانی | — | `Message[]` | `member` |
| `POST /api/v1/support/chat/messages` | ارسال پیام یا ضمیمه | `MessageInput` (فایل) ★ | `Message` | `member` |
| `GET /api/v1/support/chat/messages/{messageId}/attachment` | دریافت پیوست خود مشتری | — | binary | member |
| `GET /api/v1/admin/support/chat/messages/{messageId}/attachment` | دریافت پیوست با ثبت دسترسی | — | binary | admin:scoped |
| `GET /api/v1/admin/support/threads` | فهرست گفتگوها | — | SupportThread[] | admin:scoped |
| `GET /api/v1/admin/support/threads/{threadId}/messages` | پیام‌های گفتگو | — | Message[] | admin:scoped |
| `POST /api/v1/admin/support/threads/{threadId}/claim` | پذیرش گفتگو | `SupportAction` ★ | SupportVersion | admin:scoped |
| `POST /api/v1/admin/support/threads/{threadId}/reply` | پاسخ به مشتری | `SupportReply` ★ | SupportVersion | admin:scoped |
| `POST /api/v1/admin/support/threads/{threadId}/close` | بستن گفتگو | `SupportAction` ★ | SupportVersion | admin:scoped |
| `GET /api/v1/admin/operations/orders` | تابلوی عملیات | — | OperationOrder[] | admin:scoped |
| `POST /api/v1/admin/operations/orders/{reference}/actions` | ثبت اقدام | OperationAction ★ | OperationVersion | admin:scoped |
| `GET /api/v1/admin/operations/orders/{reference}/contacts/{channel}` | گفتگوی عملیاتی سفارش | — | ContactConversation | admin:scoped |
| `POST /api/v1/admin/operations/orders/{reference}/contacts/{channel}` | ارسال پیام عملیاتی سفارش | ContactInput ★ | ContactMessage | admin:scoped |
| `GET /api/v1/business/orders/{reference}/support` | گفتگوی عملیاتی سفارش | — | ContactConversation | business:approved-restaurant |
| `POST /api/v1/business/orders/{reference}/support` | ارسال پیام عملیاتی سفارش | ContactInput ★ | ContactMessage | business:approved-restaurant |
| `GET /api/v1/courier/orders/{reference}/support` | گفتگوی عملیاتی سفارش | — | ContactConversation | rider:active-restaurant |
| `POST /api/v1/courier/orders/{reference}/support` | ارسال پیام عملیاتی سفارش | ContactInput ★ | ContactMessage | rider:active-restaurant |

### 16 · احراز هویت ادمین، بیزینس و پیک

قالب آمادهٔ پنل با فرم ورود ایمیلی، بدون جریان تکمیل‌شدهٔ بیزینس.

ادمین و بیزینس با ایمیل همان حساب وارد می‌شوند. فرم قالب email و password و برای کد شش رقم دارد. بدون الزامی شدن ورود به پنل، /business از نشست مشتری برای درخواست نقش استفاده می‌کند. هیچ ثبت‌نام عمومی برای ادمین، پیک یا بیزینس وجود ندارد. پاسخ ورود موفق پنل با SignInResponse قالب همخوان است. authority راهنمای نمایش و دامنه روی سرور کنترل می‌شود. برای ادمین کد دومرحله‌ای لازم است، ارسال کد ورود به چالش ورود معتبر وابسته است. ورود با ایمیل از /business فقط برای دیدن وضعیت یا تقاضا به نقش قبلی نیاز ندارد.

**فایل‌های مرجع** `apps/frontend/src/@types/auth.ts`، `apps/frontend/src/views/auth/SignIn/components/SignInForm.tsx`، `apps/frontend/src/views/auth/OtpVerification/components/OtpVerificationForm.tsx`، `apps/frontend/src/views/auth/ResetPassword/components/ResetPasswordForm.tsx`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/admin/account/auth/invitations/accept` | پذیرش دعوت اولین مدیر | `FirstAdminInvite` | `Acknowledged` | `invitation` |
| `POST /api/v1/admin/account/auth/otp` | درخواست کد ادمین | `StaffOtp` | `Challenge` | `public` |
| `POST /api/v1/admin/account/auth/otp/confirm` | تأیید کد ادمین | `StaffOtpConfirm` | `StaffOtpResult` | `public` |
| `POST /api/v1/admin/account/auth/sign-in` | ورود ادمین | `Login` | `Challenge` | `public` |
| `POST /api/v1/admin/account/auth/sign-out` | خروج ادمین | — | `Acknowledged` | `member` |
| `POST /api/v1/business/account/auth/otp` | درخواست کد بیزینس | `BusinessOtp` | `Challenge` | `public` |
| `POST /api/v1/business/account/auth/otp/confirm` | تأیید کد پنل یا مجوز بازیابی | `StaffOtpConfirm` | `StaffOtpResult` | `public` |
| `POST /api/v1/business/account/auth/sign-in` | ورود ایمیلی برای درخواست نقش یا ورود به پنل | `Login` | `StaffSession یا Challenge` | `public` |
| `POST /api/v1/business/account/auth/sign-out` | خروج بیزینس | — | `Acknowledged` | `member` |
| `POST /api/v1/admin/account/auth/password/reset` | بازنشانی رمز با مجوز محدود تأیید ایمیل | `StaffReset` | `Acknowledged` | `public` |
| `POST /api/v1/business/account/auth/password/reset` | بازنشانی رمز با مجوز محدود تأیید ایمیل | `StaffReset` | `Acknowledged` | `public` |

### 17 · نقش‌های حساب

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

یک userId ثابت با چند عضویت مستقل. GET نقش‌های خود حساب و وضعیت درخواست را می‌خواند. POST در همین مسیر فقط درخواست BUSINESS را از /business ثبت می‌کند. مجوز از درخواست معلق به دست نمی‌آید. نقش در سرور و بر اساس حساب معتبر و دامنهٔ منبع بررسی می‌شود. صفحهٔ /business در apps/frontend بعد از ورود ایمیلی یک حساب عادی، فرم درخواست، وضعیت بررسی، علت رد یا پنل مجاز را نمایش می‌دهد. شناسه، ایمیل و نام درخواست‌کننده از حساب است. فرم جدید پیشنهاد اولیه است و در آن ساخت یا اتصال رستوران لازم نیست.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/account/roles` | دریافت نقش‌های حساب جاری | — | `Roles` | `member` |
| `POST /api/v1/account/roles` | درخواست BUSINESS از حساب فعلی بدون اعطای خودکار | `ApplyBusiness` ★ | `BusinessRequest` | `member` |
| `GET /api/v1/account/roles/requests` | مشاهدهٔ درخواست‌های خود | — | `BusinessRequest[]` | `member` |
| `GET /api/v1/business/account/access` | تصمیم صفحهٔ /business برای حساب واردشده | — | `BusinessEntry` | `member` |

### 18 · رسیدگی ادمین به درخواست‌ها و اعطای مستقیم نقش

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

درخواست معلق، به‌خودی‌خود اجازهٔ ورود به پنل نمی‌دهد. ادمین مجاز بدون درخواست قبلی نقش می‌دهد و هویت او در ممیزی ثبت می‌شود. تعارض با درخواست معلق باید در همان تراکنش حل شود. برداشتن یک عضویت فقط دسترسی همان نقش و دامنه را می‌بندد. تأیید درخواست فقط نقش BUSINESS در سطح account را فعال می‌کند. هیچ رستوران، شعبه، مجوز سفارش‌گیری یا محدوده‌ای ساخته نمی‌شود. نقش عادی کاربر و تمام عضویت‌های مستقل حفظ می‌شوند.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/admin/account/roles/requests` | صف درخواست‌های نقش | query `ApplicantFilter` | `BusinessRequest[]` | `admin:scoped` |
| `GET /api/v1/admin/account/roles/requests/{requestId}` | مشاهدهٔ درخواست | — | `BusinessRequest` | `admin:scoped` |
| `POST /api/v1/admin/account/roles/requests/{requestId}/approve` | تأیید و اعطای عضویت در یک تراکنش | `Approve` ★ | `BusinessRequest` | `admin:scoped` |
| `POST /api/v1/admin/account/roles/requests/{requestId}/reject` | رد با دلیل و بدون ایجاد نقش | `Reject` ★ | `BusinessRequest` | `admin:scoped` |
| `GET /api/v1/admin/account/users/{userId}/roles` | مشاهدهٔ عضویت‌های کاربر | — | `Roles` | `admin:scoped` |
| `POST /api/v1/admin/account/users/{userId}/roles` | اعطای مستقیم نقش توسط ادمین | `Grant` ★ | `Membership` | `admin:scoped` |
| `POST /api/v1/admin/account/users/{userId}/roles/{membershipId}/revoke` | لغو عضویت فقط در دامنهٔ مجاز | `Revoke` ★ | `Membership` | `admin:scoped` |
| `GET /api/v1/admin/account/users` | انتخاب حساب برای اعطای نقش یا اتصال رستوران | query `LookupQuery` | `AccountHit[]` | `admin:scoped` |

### 19 · تعریف و اتصال رستوران توسط ادمین

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

ادمین امکان تعریف مستقل رستوران دارد. ایجاد رستوران پیش‌نویس باقی می‌ماند و کشور یا محدوده‌ای را فعال نمی‌کند. رستوران و شعبهٔ فعال برای پخت دو مفهوم متفاوت‌اند. پس از گرفتن نقش، ثبت رستوران در /business انجام می‌شود. در این مسیر مالک از نشست تعیین می‌شود. ادمین از /admin نیز مستقل از درخواست کاربر می‌تواند رستوران بسازد و مالک واجد نقش را بعداً به آن وصل کند. اختیار کار روی یک رستوران از نقش BUSINESS به تنهایی حاصل نمی‌شود. ارسال برای بررسی وضعیت را از DRAFT به PENDING می‌برد. تأیید جداگانهٔ ادمین به APPROVED می‌رسد و فقط با منطقهٔ فعال، پیوند شعبه، ظرفیت و برنامهٔ مجاز سفارش می‌گیرد. رد باید دلیل داشته باشد. تغییر مؤثر نیازمند تأیید مجدد است.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/admin/resources/restaurants` | جست‌وجو برای انتخاب رستوران | query `RestaurantFilter` | `Restaurant[]` | `admin:scoped` |
| `POST /api/v1/admin/resources/restaurants` | تعریف مستقیم رستوران در وضعیت پیش‌نویس | `RestaurantInput` ★ | `Restaurant` | `admin:scoped` |
| `GET /api/v1/admin/resources/restaurants/{restaurantId}` | مشاهدهٔ رستوران | — | `Restaurant` | `admin:scoped` |
| `PUT /api/v1/admin/resources/restaurants/{restaurantId}/owner` | اتصال مالک دارای نقش بیزینس | `OwnerLink` ★ | `Restaurant` | `admin:scoped` |
| `GET /api/v1/business/resources/locations/cities` | شهرهای مجاز برای ثبت رستوران | — | `BusinessCity[]` | `business:role-or-owner` |
| `POST /api/v1/business/restaurants` | ثبت پیش‌نویس رستوران خود | `RestaurantInput` ★ | `Restaurant` | `business:role-or-owner` |
| `GET /api/v1/business/restaurants` | رستوران‌های خود یا تحت مدیریت | — | `Restaurant[]` | `business:role-or-owner` |
| `GET /api/v1/business/restaurants/{restaurantId}` | مشاهدهٔ رستوران مجاز | — | `Restaurant` | `business:role-or-owner` |
| `PUT /api/v1/business/restaurants/{restaurantId}` | ویرایش پیش‌نویس خود | `RestaurantEdit` | `Restaurant` | `business:role-or-owner` |
| `POST /api/v1/business/restaurants/{restaurantId}/submit` | ارسال مشخصات تکمیل‌شدهٔ رستوران | `Version` ★ | `Restaurant` | `business:role-or-owner` |
| `POST /api/v1/admin/resources/restaurants/{restaurantId}/approve` | تأیید جداگانهٔ پروندهٔ رستوران | `Approve` ★ | `Restaurant` | `admin:scoped` |
| `POST /api/v1/admin/resources/restaurants/{restaurantId}/reject` | رد پروندهٔ رستوران با دلیل | `Reject` ★ | `Restaurant` | `admin:scoped` |
| `POST /api/v1/admin/resources/restaurants/{restaurantId}/submit` | ارسال پیش‌نویس ادمین برای بررسی | `Version` ★ | `Restaurant` | `admin:scoped` |
| `POST /api/v1/admin/resources/restaurants/{restaurantId}/branches` | تعریف یک شعبهٔ رستوران | `AdminBranch` ★ | `Branch` | `admin:scoped` |
| `GET /api/v1/business/restaurants/{restaurantId}/branches` | انتخاب شعبه‌های همین رستوران | — | `Branch[]` | `business:role-or-owner` |

### 20 · ورود پیک با موبایل

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

کانال موبایل تأییدشده است. مسیر پیشنهادی دریافت پیامک، تأیید و مصرف یک‌بار مجوز در sign-in است. طول کد شش رقم پیشنهاد است. اگر مشتری هنگام ثبت‌نام تلفن نداده، اتصال شمارهٔ جدید فقط با اثبات شماره و احراز همان حساب انجام شود. شمارهٔ مشترک یا تأییدنشده به‌تنهایی برای ادغام حساب‌ها کافی نیست.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/courier/auth/otp` | درخواست کد پیک | `CourierOtp` | `Challenge` | `public` |
| `POST /api/v1/courier/auth/otp/confirm` | تأیید کد پیک | `CourierOtpConfirm` | `StaffProof` | `public` |
| `POST /api/v1/courier/auth/sign-in` | ورود پیک | `CourierLogin` | `CourierSession` | `public` |
| `POST /api/v1/courier/auth/sign-out` | خروج پیک | — | `Acknowledged` | `member` |
| `POST /api/v1/account/phone/otp` | شروع اتصال موبایل به حساب فعلی | `CourierOtp` | `Challenge` | `member` |
| `POST /api/v1/account/phone/otp/confirm` | تأیید اتصال موبایل به همین حساب | `CourierOtpConfirm` | `Acknowledged` | `member` |

### 21 · ثبت‌نام پیک و بررسی مستقل ادمین

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

پیک در YesRide با موبایل خودش آغاز می‌کند. پس از تأیید تلفن، ورود محدود برای تکمیل فرم یا پیگیری درخواست مجاز است. اگر مشتری قبلی با شمارهٔ تأییدنشده باشد از مسیر تأیید اتصال موبایل در همان حساب استفاده شود. POST ثبت درخواست به نام حساب جاری است. تأیید مستقل ادمین نقش RIDER را فعال می‌کند، بدون پیوند به رستوران. اعطای مستقیم نقش پیک توسط ادمین همان تصمیم صریح تأیید است و تکمیل پروفایل همچنان لازم است.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/courier/auth/sign-up` | ثبت درخواست پیک از YesRide با موبایل تأییدشده | `CourierApplicationInput` ★ | `CourierApplication` | `courier:onboarding` |
| `GET /api/v1/courier/account/application` | پیگیری وضعیت درخواست خود | — | `CourierApplication` | `courier:onboarding` |
| `GET /api/v1/admin/resources/couriers/applications` | صف بررسی ثبت‌نام پیک‌ها | query `ApplicantFilter` | `CourierApplication[]` | `admin:scoped` |
| `GET /api/v1/admin/resources/couriers/applications/{applicationId}` | جزئیات پروندهٔ پیک | — | `CourierApplication` | `admin:scoped` |
| `POST /api/v1/admin/resources/couriers/applications/{applicationId}/approve` | تأیید پیک و اعطای RIDER بدون عضویت ناوگان | `Approve` ★ | `CourierApplication` | `admin:scoped` |
| `POST /api/v1/admin/resources/couriers/applications/{applicationId}/reject` | رد درخواست پیک با دلیل | `Reject` ★ | `CourierApplication` | `admin:scoped` |

### 22 · پروفایل مشترک پیک و رابطه با رستوران

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

پیک RIDER از طریق شمارهٔ تأییدشدهٔ همان حساب وارد YesRide می‌شود. پروفایل فرد و وسیله در اختیار پیک است. بیزینس فقط محل همکاری، شعب مجاز، برنامه و وضعیت رابطه در رستوران خودش را تکمیل می‌کند. اعطای مستقیم نقش توسط ادمین هم به عنوان تأیید مدیریتی ثبت می‌شود. هیچ اعطایی جای تکمیل همکاری با رستوران را نمی‌گیرد. نقش بدون رابطهٔ فعال مجوز گرفتن شیفت یا مشاهدهٔ سفارش نیست.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/courier/profile` | وضعیت تکمیل پروفایل خود | — | `RiderProfile` | `courier:own-profile` |
| `PUT /api/v1/courier/profile` | ثبت مشخصات شخصی و وسیله | `RiderProfileInput` | `RiderProfile` | `courier:own-profile` |
| `GET /api/v1/courier/restaurants/memberships` | رابطه‌های این پیک با رستوران‌ها | — | `RiderLinkList` | `rider:approved` |
| `GET /api/v1/business/restaurants/{restaurantId}/couriers` | پیک‌های همین رستوران | — | `RiderLinkList` | `business:approved-restaurant` |
| `PUT /api/v1/business/restaurants/{restaurantId}/couriers/{membershipId}` | تکمیل ارتباط و شعب مجاز توسط بیزینس | `RiderAssignment` | `RiderLink` | `business:approved-restaurant` |
| `POST /api/v1/business/restaurants/{restaurantId}/couriers/{membershipId}/suspend` | توقف همکاری فقط در این رستوران | `Reject` ★ | `RiderLink` | `business:approved-restaurant` |

### 23 · دعوت ناوگان توسط چند رستوران

رفتار تأییدشدهٔ محصول، فیلد فرم جدید و جزئیات فنی پیشنهادی.

فقط رستوران تأییدشده و مدیر مجاز آن می‌توانند با شناسهٔ پیک تأییدشده درخواست بدهند. پیوند هر رستوران مستقل است. به‌عنوان پیشنهاد، پیک در YesRide دعوت را می‌پذیرد یا رد می‌کند. تا پیش از پذیرش و تکمیل اطلاعات پیک و شعب مجاز شیفت صادر نشود. تکرار دعوت همان جفت پیک و رستوران خدمت تکراری نسازد. پیک به عضویت رستوران درخواست اولیه نمی‌دهد.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/business/restaurants/{restaurantId}/couriers/search` | بازیابی حداقلی پیک تأییدشده با کد | query `CourierQuery` | `CourierCard[]` | `business:approved-restaurant` |
| `POST /api/v1/business/restaurants/{restaurantId}/couriers/invitations` | درخواست عضویت در ناوگان همین رستوران | `InviteCourier` ★ | `RiderLink` | `business:approved-restaurant` |
| `GET /api/v1/courier/invitations` | دعوت‌نامه‌های مستقل رستوران‌ها | — | `RiderLinkList` | `rider:approved` |
| `POST /api/v1/courier/invitations/{membershipId}/accept` | قبول درخواست عضویت همان ناوگان | `Version` ★ | `RiderLink` | `rider:approved` |
| `POST /api/v1/courier/invitations/{membershipId}/decline` | رد درخواست عضویت همان ناوگان | `Version` ★ | `RiderLink` | `rider:approved` |
| `POST /api/v1/courier/restaurants/memberships/{membershipId}/leave` | پایان همکاری بدون مأموریت باز | `Version` ★ | `RiderLink` | `rider:approved` |

### 24 · صف سفارش و آشپزخانه

قابلیت برنامه‌ریزی‌شده بدون UI نهایی.

پنل اختصاصی هنوز پیاده نشده است. این مسیرها نیازهای عملیاتی طرح قبلی‌اند. شعبه و دسترسی اپراتور با نقش BUSINESS و اتصال معتبر رستوران یا شعبه محدود شوند. پیشنهادهای باز آدرس و تلفن کامل مشتری ندارند.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/business/offers` | دعوت‌های شعب مجاز | — | `Offer[]` | `business:approved-restaurant` |
| `POST /api/v1/business/offers/{offerId}/accept` | رزرو بدون آغاز پخت | `Version` ★ | `Acknowledged` | `business:approved-restaurant` |
| `POST /api/v1/business/offers/{offerId}/decline` | رد با دلیل | `Reject` ★ | `Acknowledged` | `business:approved-restaurant` |
| `GET /api/v1/business/orders` | صف پخت شعب مجاز | — | `WorkOrder[]` | `business:approved-restaurant` |
| `POST /api/v1/business/orders/{reference}/start` | شروع پخت | `Version` ★ | `WorkOrder` | `business:approved-restaurant` |
| `POST /api/v1/business/orders/{reference}/ready` | آماده‌سازی کامل | `Version` ★ | `WorkOrder` | `business:approved-restaurant` |
| `POST /api/v1/business/orders/{reference}/delay` | اعلام تأخیر | `Delay` ★ | `WorkOrder` | `business:approved-restaurant` |
| `PATCH /api/v1/business/availability` | موجودی شعبهٔ مجاز | `Availability` | `Acknowledged` | `business:approved-restaurant` |

### 25 · شیفت و مأموریت YesRide

قابلیت برنامه‌ریزی‌شده بدون UI نهایی.

پوشهٔ yesride در حد شروع است. درخواست‌های این بخش قرارداد پیشنهادی برای مأموریت و تحویل‌اند. پیش از اجرا با UI نهایی تطبیق داده شوند. نام نقش RIDER و پیشوند API برابر courier است.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/courier/shifts` | شیفت‌های همین پیک | — | `Shift[]` | `rider:active-restaurant` |
| `POST /api/v1/courier/shifts/{shiftId}/check-in` | شروع شیفت | `Handoff` ★ | `Shift` | `rider:active-restaurant` |
| `POST /api/v1/courier/shifts/{shiftId}/check-out` | پایان شیفت | `Handoff` ★ | `Shift` | `rider:active-restaurant` |
| `GET /api/v1/courier/trips` | مأموریت‌های قابل دسترس | — | `Trip[]` | `rider:active-restaurant` |
| `POST /api/v1/courier/trips/{tripId}/accept` | پذیرش مأموریت | — ★ | `Acknowledged` | `rider:active-restaurant` |
| `POST /api/v1/courier/trips/{tripId}/decline` | رد مأموریت | — ★ | `Acknowledged` | `rider:active-restaurant` |
| `POST /api/v1/courier/packages/{packageId}/pickup` | دریافت بستهٔ صحیح | `Handoff` ★ | `Acknowledged` | `rider:active-restaurant` |
| `POST /api/v1/courier/stops/{stopId}/deliver` | تأیید تحویل | `Handoff` ★ | `Acknowledged` | `rider:active-restaurant` |
| `POST /api/v1/courier/stops/{stopId}/fail` | ثبت عدم تحویل | `Failure` ★ | `Acknowledged` | `rider:active-restaurant` |

### 26 · کشور، شهر و ناحیهٔ تحویل

قابلیت برنامه‌ریزی‌شده بدون UI نهایی.

دو مسیر countries و cities قطعی‌اند. والد در بدنه یا فیلتر مشخص می‌شود و در مسیر کشور تو در تو نیست. نام فیلدهای فرم پنل جدید پیشنهادی است. ایجاد همیشه DRAFT است. فعال‌سازی مستقل هر سطح، بررسی والد، کنترل نسخه، هندسه، شعبه و سیاست و ثبت عامل مجاز الزامی است.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/admin/resources/locations/countries` | فهرست کشورها | — | `Country[]` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/countries` | ایجاد دستی پیش‌نویس کشور | `CountryInput` ★ | `Country` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/countries/{countryId}` | مشاهدهٔ کشور | — | `Country` | `admin:scoped` |
| `PUT /api/v1/admin/resources/locations/countries/{countryId}` | ویرایش پیش‌نویس کشور | `CountryEdit` | `Country` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/countries/{countryId}/validate` | اعتبارسنجی کشور | `Gate` ★ | `Country` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/countries/{countryId}/activate` | فعال‌سازی دستی کشور | `Gate` ★ | `Country` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/countries/{countryId}/pause` | توقف کشور | `Gate` ★ | `Country` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/countries/{countryId}/archive` | بایگانی کشور | `Gate` ★ | `Country` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/cities` | فهرست شهرها | query `CountryQuery` | `City[]` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/cities` | ایجاد دستی پیش‌نویس شهر | `CityInput` ★ | `City` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/cities/{cityId}` | مشاهدهٔ شهر | — | `City` | `admin:scoped` |
| `PUT /api/v1/admin/resources/locations/cities/{cityId}` | ویرایش پیش‌نویس شهر | `CityEdit` | `City` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/cities/{cityId}/validate` | اعتبارسنجی شهر | `Gate` ★ | `City` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/cities/{cityId}/activate` | فعال‌سازی دستی شهر | `Gate` ★ | `City` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/cities/{cityId}/pause` | توقف شهر | `Gate` ★ | `City` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/cities/{cityId}/archive` | بایگانی شهر | `Gate` ★ | `City` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/zones` | فهرست منطقهها | query `CityQuery` | `Zone[]` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones` | ایجاد دستی پیش‌نویس منطقه | `ZoneInput` ★ | `Zone` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/zones/{zoneId}` | مشاهدهٔ منطقه | — | `Zone` | `admin:scoped` |
| `PUT /api/v1/admin/resources/locations/zones/{zoneId}` | ویرایش پیش‌نویس منطقه | `ZoneEdit` | `Zone` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/validate` | اعتبارسنجی منطقه | `Gate` ★ | `Zone` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/activate` | فعال‌سازی دستی منطقه | `Gate` ★ | `Zone` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/pause` | توقف منطقه | `Gate` ★ | `Zone` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/archive` | بایگانی منطقه | `Gate` ★ | `Zone` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/versions` | ایجاد پیش‌نویس جدید مرز | `ZoneEdit` ★ | `Zone` | `admin:scoped` |
| `GET /api/v1/admin/resources/locations/countries/{countryId}/history` | تاریخچه و تعداد شعب و سفارش‌های باز | — | CountryHistory | admin:scoped |
| `POST /api/v1/admin/resources/locations/countries/{countryId}/restore` | بازگردانی نسخه به پیش‌نویس | MarketRestore ★ | Country | admin:scoped |
| `GET /api/v1/admin/resources/locations/cities/{cityId}/history` | تاریخچه و تعداد شعب و سفارش‌های باز | — | CityHistory | admin:scoped |
| `POST /api/v1/admin/resources/locations/cities/{cityId}/restore` | بازگردانی نسخه به پیش‌نویس | MarketRestore ★ | City | admin:scoped |
| `GET /api/v1/admin/resources/locations/zones/{zoneId}/history` | تاریخچه و تعداد شعب و سفارش‌های باز | — | ZoneHistory | admin:scoped |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/restore` | بازگردانی نسخه به پیش‌نویس | MarketRestore ★ | Zone | admin:scoped |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/preview` | پیش‌نمایش با یک پین | `Preview` | `Serviceability` | `admin:scoped` |
| `POST /api/v1/admin/resources/locations/zones/{zoneId}/publish-version` | انتشار دستی نسخهٔ مرز معتبر | `Publish` ★ | `Zone` | `admin:scoped` |
| `PUT /api/v1/admin/resources/branches/{branchId}/zones` | اتصال شعبه و محدوده‌های مصوب | `ZoneLinks` | `Acknowledged` | `admin:scoped` |
| `GET /api/v1/admin/resources/audit` | گزارش اقدامات مدیر مجاز | — | `Audit[]` | `admin:scoped` |
| `POST /api/v1/admin/resources/menu/versions` | ایجاد نسخهٔ پیش‌نویس منو | `Gate` ★ | `Acknowledged` | `admin:scoped` |
| `POST /api/v1/admin/resources/menu/versions/publish` | انتشار اقلام فعال و بازبینی‌شده | `Gate` ★ | `Acknowledged` | `admin:scoped` |

### 27 · مدیریت قیمت و دستور غذا

فرم نمایشی موجود، انتقال به مدیریت مجاز لازم است.

فرم موجود دمو است. کنترل مجوز و دامنه روی سرور لازم است. قیمت نمایشی پس از تبدیل به واحد خرد ذخیره شود. ویرایش recipe با rules و previous از بازنویسی تغییر هم‌زمان جلوگیری می‌کند. خروجی تصویر و پرامپت و جست‌وجوی فهرست محلی‌اند. شناسهٔ id در بدنه با itemId مسیر یکسان باشد. مبلغ معتبر فرم EUR از ۰٫۰۱ تا ۹۹۹٫۹۹ است.

**فایل‌های مرجع** `apps/application/src/app/admin/page.tsx`، `apps/application/src/app/admin/recipe-editor.tsx`، `apps/application/src/shared/use-recipes.ts`، `apps/application/src/shared/use-catalog.ts`

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `GET /api/v1/admin/resources/menu/items` | محصولات مجاز برای مدیریت | — | `Menu` | `admin:scoped` |
| `PUT /api/v1/admin/resources/menu/items/{itemId}/recipes` | ذخیرهٔ تغییرات دستور غذا | `RecipeUpdate` | `Recipes` | `admin:scoped` |
| `PUT /api/v1/admin/resources/menu/items/{itemId}/price` | ویرایش قیمت بازار جاری | `PriceUpdate` | `MenuItem` | `admin:scoped` |
| `PUT /api/v1/admin/resources/menu/items/{itemId}/review` | تأیید اطلاعات محصول، آلرژن‌ها و وضعیت انتشار | `MenuReview` | `MenuItem` | `admin:scoped` |
| `DELETE /api/v1/admin/resources/menu/items/{itemId}/price` | بازنشانی قیمت به نسخهٔ تأییدشده | — | `MenuItem` | `admin:scoped` |

### 28 · بازپرداخت و وب‌هوک

قابلیت برنامه‌ریزی‌شده بدون UI نهایی.

عملیات مالی سمت سرور و مستقل از فرم مشتری است. ارائه‌دهنده، امضای رویداد و یکتایی اثر مالی کنترل شوند.

| مسیر کامل | کاربرد | ورودی | خروجی | دسترسی |
| --- | --- | --- | --- | --- |
| `POST /api/v1/admin/orders/{reference}/refunds` | بازپرداخت با ثبت دلیل | `Refund` ★ | `Acknowledged` | `admin:scoped` |
| `POST /api/v1/webhooks/stripe` | ثبت رویداد معتبر ارائه‌دهنده | `ProviderEvent` | `Acknowledged` | `signed-webhook` |


## ظرفیت و زمان رسیدن

هر شعبه آشپزخانهٔ مستقلی دارد. ظرفیت برابر مجموع ظرفیت اجاق‌های همان شعبه است. هر پیتزا یک جایگاه مصرف می‌کند. نوشیدنی جایگاه نمی‌گیرد. سفارش بین شعب تقسیم نمی‌شود. برای بیش از پنج پیتزا حداقل زمان رسیدن یک ساعت است. مشتری فقط از Yespiz خرید می‌کند و اطلاعات شعبه را نمی‌بیند.

در /api/v1 مسیرهای جدید برنامهٔ کاری به شرح زیرند.

- GET /business/restaurants/{restaurantId}/branches/hours و GET /admin/resources/restaurants/{restaurantId}/branches/hours برای زمان محلی، توقف و ظرفیت
- PUT /business/restaurants/{restaurantId}/branches/{branchId}/hours برای ساعات و استثناها، زمان آماده‌سازی و زمان حمل
- PUT /admin/resources/restaurants/{restaurantId}/branches/{branchId}/pause برای توقف مستقل
- POST /resources/locations/serviceability برای پیش‌بررسی بدون رزرو
- POST /checkout/match-requests با Idempotency-Key و آدرس ذخیره‌شده برای رزرو پنج‌دقیقه‌ای اجاق و دریافت promisedAt و subtotal به سنت. درخواست جدید همان حساب جایگزین رزرو قبلی می‌شود.
- GET /checkout/match-requests/{matchRequestId} برای بررسی انقضای رزرو توسط صاحب حساب

## پیش‌فاکتور وین

POST /api/v1/checkout/quotes پس از رزرو، همان سبد و addressId و matchRequestId و paymentMethod را می‌گیرد. ارسال مجدد همان مشخصات تا انقضا همان quoteId را بازمی‌گرداند. مبلغ و آلرژن‌ها از سرور می‌آیند. مغایرت سبد، آدرس، نسخهٔ منو یا انقضا پاسخ 409 دارد. مبلغ تحویل صفر و ودیعه مستقل از تخفیف است. برای انتشار نوشیدنی، ادمین packaging را در MenuReview ثبت می‌کند. مبلغ ودیعه برای هر ظرف صفر یا ۲۵ سنت و نیازمند تأیید عملیات است. پرداخت یا کسر وجه بخشی از این درخواست نیست.

## سفارش و صف پخت

ثبت سفارش با POST /api/v1/orders فقط quoteId و هدر Idempotency-Key می‌گیرد. هر پیش‌فاکتور یک بار مصرف می‌شود. GET /api/v1/orders و GET /api/v1/orders/{reference} فقط سفارش‌های صاحب حساب را برمی‌گردانند. POST /api/v1/orders/{reference}/cancel برای سفارش در انتظار پرداخت است. GET /api/v1/orders/{reference}/payments وضعیت را می‌خواند. POST همان مسیر با decline فقط شبیه‌ساز محیط تست و توسعه است. تأیید آزمایشی موجودی را در پایگاه دادهٔ توسعه کسر و صف پخت را فعال می‌کند. هیچ مبلغ واقعی منتقل نمی‌شود.

GET /api/v1/business/orders صف شعب مجاز مالک را بدون نشانی مشتری می‌دهد. POST /api/v1/business/orders/{reference}/start و delay و ready با expectedVersion و Idempotency-Key انجام می‌شوند. delay به minutes هم نیاز دارد. نام و گزینه‌های محصولات از نسخهٔ خرید خوانده می‌شوند. آماده شدن سفارش ظرفیت اجاق را آزاد می‌کند.


## شیفت و تحویل

در پنل بیزینس، Manage fleet برای هر همکاری فعال فرم برنامه‌ریزی و ویرایش شیفت دارد. زمان ورودی با منطقهٔ زمانی نمایش‌داده‌شده در پنل به ISO تبدیل می‌شود. در YesRide برنامه با ساعت محلی شهر شعبه نمایش داده می‌شود. ظرفیت حمل و دقیقه‌های جابه‌جایی از شعبهٔ قبلی را مالک وارد می‌کند. سرور تداخل بین چند رستوران و حضور هم‌زمان را کنترل می‌کند.

کد حضور ۹۰ ثانیه و کد دریافت یا تحویل ۱۲۰ ثانیه اعتبار دارد. پنج تلاش مجاز است. QR یا PIN فقط برای عملیات مربوط معتبر است. در دستگاه فاقد BarcodeDetector از PIN استفاده کنید. در سفارش تک‌بسته‌ای، پیک در شیفت فعال شعبه با ظرفیت کافی پیشنهاد را می‌بیند، قبول یا رد می‌کند و پس از آماده‌شدن با کد بیزینس بسته را تحویل می‌گیرد. نشانی مقصد فقط در مسیر تحویل نمایش داده می‌شود. مشتری در جزئیات سفارش کد تحویل را نشان می‌دهد. گزارش مشکل در پنل Delivery ادمین قابل پیگیری و ادامه با ثبت دلیل است.


## ظرفیت ارسال

رزرو سفارش فوری به شیفت حاضر و دارای ظرفیت حمل کافی تا زمان وعده نیاز دارد. برای آینده، شیفت برنامه‌ریزی‌شدهٔ همان شعبه هم بررسی می‌شود. در نبود پیک، دلیل NO_COURIER به مشتری برمی‌گردد. با شروع پخت، پیشنهاد دو دقیقه اعتبار دارد. قبول و رد با offerId انجام می‌شود. پیشنهاد قبلی بعد از ارسال مجدد معتبر نیست. بیزینس با POST /api/v1/business/orders/{reference}/reoffer پیشنهاد منقضی را دوباره می‌فرستد. ادمین هشدار رد و انقضا را با GET /api/v1/admin/delivery/dispatch-alerts می‌بیند.


## نظر و علاقه‌مندی

GET و PUT در /api/v1/orders/{reference}/review نظر همان مشتری را فقط برای سفارش پرداخت‌شده و تحویل‌شده می‌خوانند و ویرایش می‌کنند. نبود نظر پاسخ 404 و تحویل ناقص پاسخ 409 دارد. امتیاز ۱ تا ۵ و متن حداکثر ۲۰۰۰ کاراکتر است. امتیاز سفارش جدا از امتیاز محصول نگهداری می‌شود.

GET /api/v1/account/favorites فهرست ids حساب را می‌دهد. PUT و DELETE روی /api/v1/account/favorites/{itemId} افزودن و حذف تکرارپذیر را انجام می‌دهند. افزودن فقط برای پیتزای منتشرشده و فعال مجاز است. فهرست مهمان محلی است.


## اعلان و پیگیری

صندوق اعلان GET /api/v1/account/notifications فیلتر tab با مقادیر all، orders و account دارد. جزئیات و ثبت خواندن با GET /api/v1/account/notifications/{notificationId} و PUT /api/v1/account/notifications/{notificationId}/read انجام می‌شوند. GET /api/v1/orders/{reference}/tracking خط زمانی همان سفارش را با نسخه و زمان و در صورت تأخیر با تعداد دقیقه برمی‌گرداند. موقعیت ساختگی به مشتری داده نمی‌شود.


## موقعیت پیک

PUT و DELETE روی /api/v1/courier/trips/{tripId}/position برای پیک مأمور در شیفت فعال و پس از دریافت بسته است. YesRide با انتخاب پیک و در پیش‌زمینه هر ۱۵ ثانیه موقعیت را ارسال می‌کند. سرور دادهٔ قدیمی‌تر از ۳۰ ثانیه، ترتیب زمانی معکوس یا خطای بیش از ۲۰۰ متر را نمی‌پذیرد. مختصات با سه رقم اعشار ذخیره می‌شوند. پاسخ tracking برای مشتری سفارش تا ۴۵ ثانیه از مشاهده شامل position و destination و positionAt و positionTtlMs است. در حالت عادی کار پاک‌سازی هر ۱۵ ثانیه اجرا می‌شود. پایان مأموریت یا گزارش مشکل مختصات را حذف می‌کند.

## پشتیبانی سفارش

در GET و POST مسیر `/api/v1/support/chat/messages`، پارامتر اختیاری query به نام `reference` شمارهٔ کامل سفارش است. نبودن آن گفتگوی عمومی حساب را انتخاب می‌کند. سفارش ناموجود یا متعلق به حساب دیگر 404 می‌دهد. برای POST یک Idempotency-Key مستقل بفرستید. پاسخ پشتیبانی اعلان حساب با supportReference دارد. شناسهٔ گفتگو و وضعیت آن در supportId و supportState تابلوی ادمین قرار می‌گیرند.

## تماس عملیاتی

در پنل ادمین channel برابر kitchen یا courier است. ابتدا GET و سپس POST با context دریافتی، متن تا ۱۰۰۰ نویسه و Idempotency-Key ارسال شود. در تغییر مخاطب، متن پیشین خودکار ارسال نشود. دسترسی با پایان مأموریت قطع می‌شود.

## کنترل مرز بازار

ویرایش با PUT به دلیل و expectedVersion نیاز دارد. شهر برای اعتبارسنجی به boundary نیاز دارد. بازگردانی با شمارهٔ نسخهٔ پیشین، شمارهٔ جاری و دلیل فقط روی رکورد غیرفعال و بایگانی‌نشده انجام می‌شود. تعارض نسخه یا همپوشانی 409 و هندسهٔ نامعتبر یا خارج از شهر 422 است.


## انتخاب شهر و انتشار منو

قیمت، تأیید، انتشار و امتیاز هر محصول برای هر شهر مستقل است. کپی، پیش‌نویس مقصد را جایگزین می‌کند. قیمت‌ها باید دوباره تأیید شوند و منوی منتشرشده تا انتشار بعدی تغییر نمی‌کند.

- `GET /api/v1/resources/locations/cities?summary=true` فهرست سبک شهرها را می‌دهد. برای دریافت مرزها پارامتر را حذف کنید.
- در درخواست منو از `?cityId=UUID` استفاده کنید. در صورت ابهام سرور 409 و `CITY_REQUIRED` می‌دهد. آدرس ذخیره‌شده باید متعلق به همان حساب و در شهر انتخابی باشد.
- `POST /api/v1/admin/resources/menu/copy?cityId=UUID` با هدر `Idempotency-Key` و بدنهٔ شامل `sourceCityId` و `expectedVersion` مقصد، مقدار `revision` جدید را برمی‌گرداند.


## انتقال سبد مهمان

پس از ورود موفق، سبد ساده، پیتزای سفارشی، شهر انتخابی، آدرس و پین مهمان یک بار منتقل شوند. سقف هر ردیف ۲۰ و مجموع ردیف‌ها ۵۰ است. در صورت عبور از سقف یا خطای ذخیره‌سازی، امکان تلاش مجدد در پرداخت باقی بماند. قیمت از منوی فعلی شهر محاسبه شود. ثبت دوبارهٔ همان آدرس با نام، مختصات و همهٔ جزئیات یکسان برای همان حساب، رکورد موجود را برمی‌گرداند. واحد متفاوت رکورد مستقل دارد.


## ثبت‌نام YesRide

ثبت درخواست در YesRide با نام، وسیله، مدل، پلاک و یادداشت. شماره از نشست تأییدشده خوانده می‌شود. نوع وسیله یکی از bicycle، ebike، scooter و car است. حداکثر طول نام ۱۰۰ و هر یک از مدل، پلاک و یادداشت ۵۰۰ نویسه است. درخواست ردشده با علت نمایش داده می‌شود و قابل ارسال مجدد است. تأیید درخواست و اعطای مستقیم نقش به متقاضی هر دو اطلاعات ثبت‌شده را برای پروفایل پیک حفظ می‌کنند. عضویت ناوگان جداگانه است.


## پوشش هر آشپزخانه

در مسیر `/api/v1/admin/resources/branches/{branchId}/zones` ادمین با GET فهرست نام‌ها، وضعیت انتخاب فعلی linked، امکان انتخاب جدید eligible و نسخهٔ شعبه را می‌خواند. با PUT و ارسال zoneIds و expectedVersion فهرست کامل جایگزین می‌شود. آرایهٔ خالی همهٔ اتصال‌ها را حذف می‌کند. نسخهٔ قدیمی ۴۰۹، شناسهٔ نامعتبر یا تکراری ۴۲۲ و دسترسی بیزینس ۴۰۳ می‌گیرد. فعلاً برای پیوند جدید، نقطهٔ آشپزخانه باید داخل محدودهٔ فعال و منتشرشدهٔ همان شهر باشد.


## صف آشپزخانه و برچسب بسته

در GET /api/v1/business/orders مقدار menuRevision نسخهٔ خرید است. برای هر قلم، instructions فهرست یکتای مواد را با مقدار change برمی‌گرداند. از ‎−۲ برای حذف، ‎−۱ برای نصف، صفر برای مقدار معمول و اعداد مثبت برای تعداد سهم اضافه استفاده می‌شود. در نمایش مجدد، toppings و removed را به این فهرست اضافه نکنید. مقدار crossContact و فهرست allergens به نسخهٔ زمان خرید تعلق دارند. پس از شروع آماده‌سازی، packageId برای چاپ برچسب در دسترس است. برچسب فاقد آدرس مشتری، نام شعبه، رمز و کد تحویل است.


## اعزام تکی

در شروع پخت، پیشنهاد دو دقیقه‌ای برای پیک‌های واجد شرایط همان شعبه باز می‌شود. در GET /api/v1/courier/trips، نام شعبه، موعد تحویل با احتساب تأخیر و تعداد دقیقه‌های تأخیر در branchName، promisedAt و delayMinutes قرار دارند. آدرس و توضیحات فقط پس از برداشت برای پیک مأمور برمی‌گردد.

در GET /api/v1/admin/delivery/dispatch-alerts، مقدار eligibleCouriers شمار پیک‌های واجد شرایط همان پیشنهاد در لحظهٔ درخواست است. کمبود پیک بدون انتظار برای پایان مهلت در تازه‌سازی بعدی پنل دیده می‌شود. پنل باز هر ۲۰ ثانیه بررسی می‌کند. پس از پذیرش، پرونده در بخش عملیات قابل پیگیری می‌ماند.


### R06 | توقف تحویل

در پاسخ GET /api/v1/orders/{reference}/tracking فیلد deliveryPaused هنگام گزارش حل‌نشده فعال می‌شود. در این حالت مختصات و eta در سطح اصلی پاسخ حذف می‌شوند. توضیح داخلی پیک و ادمین به مشتری ارسال نمی‌شود. پس از ادامه، deliveryResumedAt زمان تصمیم را مشخص می‌کند تا حتی اگر توقف بین دو نوبت دریافت وضعیت رخ داد، کد قبلی از صفحه حذف شود. مشتری باید کد تازه بگیرد.


### D06 | اعلان داخل اپ برای توقف و ادامه

اعلان‌های توقف و ادامهٔ تحویل در صندوق مشتری ثبت شدند. جداسازی حساب‌ها در API و بازگشت از اعلان به همان سفارش در Chrome بررسی شد. مهاجرت 035 برای هر پرونده یک اعلان delivery-paused و یک اعلان delivery-resumed را در همان تراکنش تغییر وضعیت پشتیبانی می‌کند. مسیر GET /api/v1/account/notifications?tab=orders فقط اطلاعات عمومی اعلان و مرجع سفارش را برمی‌گرداند. متن اعلان در اپ به انگلیسی و آلمانی اتریش موجود است.


### D06 | تنظیمات حساب

ده کلید تنظیمات صدا و اعلان به حساب متصل شد. حفظ اعلان ضروری با خاموشی کلیدها، جداسازی حساب‌ها، بازخوانی و شکست ذخیره در قطعی آزمایش شد. مسیر /api/v1/account/preferences/sounds با GET و PUT و مدل Sounds کار می‌کند. مهاجرت 036 لازم است. PUT هر ده مقدار بولی را می‌خواهد و فیلد اضافی یا ناقص خطای 422 دارد. برای حساب بدون تنظیمات، general و sound و payments روشن و بقیه خاموش‌اند. تنظیمات محلی دمو به سرور منتقل نمی‌شوند. هنگام بازکردن تنظیمات، صدای رابط از پاسخ سرور در حافظهٔ محلی حساب به‌روز می‌شود. ارسال تبلیغات و پوش فعال نشده است.


### A09 | زبان حساب

انتخاب زبان انگلیسی و آلمانی اتریشی به حساب متصل شد. بازیابی از سرور پس از پاک‌کردن زبان محلی، خطای ذخیره در قطع شبکه و جداسازی حساب‌ها آزموده شد. مهاجرت 037 لازم است. مسیر /api/v1/account/preferences/language با GET و PUT از مدل Language استفاده می‌کند. فیلد locale فقط en و de-AT را می‌پذیرد. زبان مهمان محلی است. اگر حساب هنوز زبان ذخیره‌شده ندارد، اپ زبان محلی را در Accept-Language ارسال می‌کند. انتخاب صریح حساب مقدم است.


### A09 | انتخاب نشانی تحویل

انتخاب نشانی در صفحهٔ اصلی و پرداخت به حساب وصل شد. در Chrome حفظ پیش‌نویس مهمان، خطای تغییر نشانی در قطعی و بازیابی انتخاب پرداخت از سرور بررسی شد. مسیر PUT /api/v1/account/preferences/delivery-address با selectedId از نوع UUID دفتر نشانی AddressBook را برمی‌گرداند. GET /api/v1/account/addresses برای بازیابی انتخاب استفاده می‌شود. شناسهٔ نامعتبر خطای 422 و شناسهٔ ناموجود یا متعلق به حساب دیگر خطای 404 دارد. حذف انتخاب فعال، اولین نشانی باقی‌مانده را برمی‌گرداند. این تغییر از ستون selected موجود استفاده می‌کند.


## S09 | دعوت مشتری و تخفیف شهر

کد ۱۲ کاراکتری از GET /api/v1/account/invitations/code خوانده می‌شود. در POST /api/v1/account/auth/sign-up فیلد invitationCode اختیاری است. خطای 422 با INVALID_INVITATION امکان اصلاح یا حذف کد و استفادهٔ دوباره از تأیید ایمیل معتبر را می‌دهد.

GET و PUT در /api/v1/admin/resources/referrals?cityId={uuid} مخصوص ادمین هستند. پاسخ آغازین دارای version برابر صفر و rule برابر null است. برای PUT نسخهٔ فعلی را در expectedVersion بفرستید. تغییر هم‌زمان با خطای 409 رد می‌شود. نمونهٔ آزمایشی به شرح زیر است.

    {"expectedVersion":0,"rule":{"enabled":true,"percent":15,"capCents":550,"minimumCents":1200}}

در پاسخ قیمت‌گذاری، referralDiscount بر حسب سنت در discount محاسبه شده است. آن را دوباره از total کم نکنید. تخفیف در شهر مقصد تعیین می‌شود و اولین پرداخت موفق در هر شهر، واجد شرایط بودن را پایان می‌دهد.
