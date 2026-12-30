import fs from 'node:fs';
import {chromium} from '../../apps/backend/browser-test/node_modules/playwright-core/index.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
process.chdir(import.meta.dirname);
const groups={extra:'تست‌های تکمیلی',web:'سایت با مسیر اصلاح‌شدهٔ موقت',flows:'مسیر چهار نقش',ride:'پیک با پاسخ شبیه‌سازی‌شده',cash:'آزمایش پرداخت نقدی'};
const notes={
  'dashboard-1280':'برچسب‌های نوار کناری مدیریت به هم چسبیده‌اند.',
  'kitchen-1280':'در پنل آشپزخانه سه مسیر مجزا در یک ردیف بدون فاصله نمایش داده می‌شوند.',
  'screen-5':'شماره از قبل کد اتریش را دارد، اما خطا دوباره کد کشور می‌خواهد.',
  'screen-103':'سال و انتهای انتخابگر تاریخ در دید اولیه کامل نیست.',
  'screen-130':'برچسب فیلتر برداشت از محدودهٔ دکمه بیرون می‌زند.',
  'profile-account-360':'برچسب‌های کم‌رنگ فرم حساب نمونهٔ مناسب برای بررسی کنتراست‌اند.',
  'screen-62':'دکمهٔ اعلام رسیدن روی جزئیات پرداخت و لبهٔ پشتیبانی افتاده است.',
  'screen-71':'هم‌پوشانی در پرداخت بازشدهٔ مأموریت بعدی هم تکرار می‌شود.',
  'screen-60':'در حالت تأخیر، پایین دکمهٔ اعلام رسیدن تا قبل از اسکرول بریده است.',
  'screen-66':'در نمای پیشنهاد دو مقصد، دکمه‌های پذیرش و رد کامل دیده نمی‌شوند.',
  'search-empty':'برای جست‌وجوی بدون گلوتن، پیشنهاد عمومی بدون تأیید تناسب نمایش داده می‌شود.',
  'review':'تأیید پرداخت نقدی با پاسخ آزمایشی رزرو و قیمت.',
  'confirmed':'نتیجهٔ فشردن دکمهٔ تأیید نقدی در بستهٔ محلی.',
  'no-storage':'بارگذاری منو با فضای ذخیره‌سازی مسدود شکست خورد.',
  'reloaded':'تلاش مجدد کاربر را به همان خطا برگرداند.',
  'de-menu':'متن گزینهٔ گیاه‌خواری در لبهٔ کارت قطع می‌شود.',
  'menu360':'برش متن آلمانی در نسخهٔ وب هم دیده می‌شود.',
  'de-reviews':'تعداد مفرد با برچسب جمع و زمان صفر روز نمایش داده می‌شود.',
  'first-menu':'بدون انتخاب شهر، فضای فهرست خالی می‌ماند.',
  'switched':'قیمت پس از تغییر شهر از ۱۹ به ۲۲ یورو رسید.',
  'new-price':'مبلغ جدید در تسویه هم حفظ شد.',
  'admin-invalid':'خطای بازیابی رمز محل ایراد را مشخص نمی‌کند.',
  'business-invalid':'پیام عمومی برای نشانی ایمیل اشتباه.',
  'payment-cash-360':'پس از انتخاب پرداخت نقدی، عنوان دکمه هنوز «ادامه به پرداخت» است.',
  'courier-active-360':'در نبود نقشه، متن مقصد و راهنمای مسیر همچنان در دسترس است.',
  'help360':'اعتبار آیکن انگلیسی وسط پاسخ آلمانی دربارهٔ اپ قرار گرفته است.',
  'ride-invalid':'برای شمارهٔ کوتاه راهنمای کد کشور نمایش داده شد.',
  'de-settled':'پس از پایان پیام افزودن، کنترل تعداد دوباره دیده می‌شود.',
  'de-add':'پیام و دو نشانگر سبد، کنترل تعداد را موقتاً می‌پوشانند.',
  'de-missing':'پاسخ سرور فایل موقت برای مسیری که صادر نشده است. رفتار محیط عمومی نامشخص است.',
  'courier-login-390':'فریم در زمان شروع برنامه ضبط شده است. برای فرم نهایی تصویر ride را ببینید.'
};
const items=Object.keys(groups).flatMap(g=>fs.existsSync(g)?fs.readdirSync(g).filter(f=>f.endsWith('.png')&&!f.startsWith('error-')).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(f=>[g,f.slice(0,-4)]):[]);
const content=items.map(([g,n])=>'<a target="_blank" data-group="'+g+'" href="'+g+'/'+n+'.png"><img loading="lazy" src="'+g+'/'+n+'.png" alt="'+n+'"><b dir="ltr">'+n+'</b><span>'+(notes[n]||'')+'</span></a>').join('');
const html=`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>گالری ارزیابی Yespiz</title>
<style>*{box-sizing:border-box}body{margin:0;background:#111411;color:#f5f7f0;font:15px/1.9 Tahoma,Arial,sans-serif}header,main{max-width:1540px;margin:auto;padding:24px}h1{font-size:26px;margin:0;color:#dcfc59}p{margin:5px 0 16px;color:#c3c7c0}button,input{font:inherit;padding:7px 14px;border:1px solid #50574c;background:#222721;color:inherit;border-radius:12px;margin:4px;cursor:pointer}input{cursor:text;width:min(100%,270px)}button[aria-pressed=true]{background:#dcfc59;color:#111411}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:16px;padding-top:0}a{display:flex;flex-direction:column;background:#20251e;border-radius:14px;padding:12px;text-decoration:none;color:#fff;gap:7px}a[hidden]{display:none}img{width:100%;height:360px;object-fit:contain;background:#161914;border-radius:6px}b{text-align:center}span{font-size:14px;color:#e1f59b}a:focus-visible,a:hover{outline:2px solid #dcfc59}output{display:block;margin:10px}</style>
<header><h1>بازبینی تصویری Yespiz و YesRide</h1><p>اجرای محلی ۲۹ دسامبر ۲۰۲۶ با حساب‌های ساختگی. برای مشاهدهٔ تصویر کامل روی آن بزنید. برخی تصاویر وضعیت گذرا یا خطای عمدی را نشان می‌دهند.</p><nav><button value="all" aria-pressed="true">همه</button><button value="notes">تصاویر توضیح‌دار</button>${Object.entries(groups).map(([k,v])=>'<button value="'+k+'">'+v+'</button>').join('')}<input type="search" placeholder="جست‌وجو، مثلاً menu یا 360" aria-label="جست‌وجوی تصویر"></nav><output aria-live="polite"></output></header><main>${content}</main>
<script>const buttons=[...document.querySelectorAll('button')],q=document.querySelector('input'),cards=[...document.links];function filter(){let count=0;const val=buttons.find(b=>b.ariaPressed==='true').value;for(const c of cards){c.hidden=!((val==='all'||val===c.dataset.group||(val==='notes'&&c.querySelector('span').textContent))&&c.textContent.toLowerCase().includes(q.value.toLowerCase().trim()));if(!c.hidden)count++}document.querySelector('output').textContent=count.toLocaleString('fa')+' تصویر'}for(const b of buttons)b.onclick=()=>{buttons.forEach(t=>t.ariaPressed=String(t===b));filter()};q.oninput=filter;filter()</script></html>`;
fs.writeFileSync('gallery.html',html);
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(90000);
 await page.goto(pathToFileURL(resolve('gallery.html')).href);
 for(const g of ['all','notes',...Object.keys(groups)]){
   await page.locator('button[value="'+g+'"]').evaluate(e=>e.click());
   console.log(g,await page.locator('a:visible').count());
 }
 await page.locator('button[value=all]').evaluate(e=>e.click());
 await page.locator('input').fill('menu');
 if(!await page.locator('a:visible').count()) throw Error('Search');
 await page.locator('input').fill('');
 await page.addStyleTag({content:'header{display:none} main{direction:ltr;grid-template-columns:repeat(8,1fr);padding:0;gap:3px}a{padding:0;gap:0}img{height:253px}b{font:12px/1.4 Arial}span{display:none}'});
 for (let i=0;i<items.length;i+=40){
   await page.evaluate(async start=>{const links=[...document.links];links.forEach((c,j)=>c.hidden=j<start||j>=start+40);await Promise.all(links.slice(start,start+40).map(c=>{const img=c.querySelector('img');img.loading='eager';return img.decode()}))},i);
   await page.screenshot({path:'sheet'+i/40+'.png',fullPage:true});
 }
}finally{await browser.close()}
