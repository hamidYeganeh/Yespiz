import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const dir = fileURLToPath(new URL('../../../output/journey-review/', import.meta.url));
const sections = {
  'خرید و تحویل': {
    home:'خانه', menu:'منوی شهر', product:'جزئیات محصول', basket:'سبد خرید', payment:'مرور سفارش',
    orders:'سفارش‌های باز', incident:'توقف تحویل', notifications:'اعلان‌های تحویل', 'completed-orders':'سفارش‌های تکمیل‌شده',
  },
  'ورود و حساب': {
    'auth-methods':'راه‌های ورود', 'auth-sign-in':'ورود با ایمیل', 'auth-forgot-password':'بازیابی رمز', signup:'ثبت‌نام',
    profile:'پروفایل', 'profile-account':'حساب کاربری', 'profile-settings':'تنظیمات', 'profile-address':'نشانی‌ها',
    'profile-language':'زبان', 'profile-help':'راهنما', 'profile-payment':'روش‌های پرداخت', 'profile-sounds':'صداها',
    'profile-offers':'پیشنهادها', 'expired-offer':'پیشنهاد منقضی', 'profile-invite':'دعوت دوستان',
    'profile-favorites':'علاقه‌مندی‌ها', 'profile-security':'امنیت حساب',
  },
  'رستوران و پیک': {
    kitchen:'صف آشپزخانه', branch:'صورتحساب شعبه', 'courier-login':'ورود پیک',
    'courier-review':'انتظار تأیید پیک', 'courier-active':'مأموریت در حال انجام',
  },
  'مدیریت': {
    'admin-login':'ورود مدیر', dashboard:'داشبورد', 'admin-access':'دسترسی‌ها', markets:'بازارها',
    'admin-restaurants':'رستوران‌ها', catalog:'مدیریت منو', 'admin-operations':'عملیات سفارش',
    delivery:'مدیریت تحویل', 'admin-support':'پشتیبانی', payments:'تنظیمات پرداخت', finance:'امور مالی',
  },
};
const files = await readdir(dir);
const cards = [];
let count = 0;
const findings = [];
for (const [group, pages] of Object.entries(sections)) {
  for (const [key, title] of Object.entries(pages)) {
    const sizes = [360,390,1280].filter(w => files.includes(key+'-'+w+'.json'));
    if (sizes.length !== 2) throw Error('Missing layout pair for ' + key);
    const pictures = [];
    for (const width of sizes) {
      const base = join(dir, key+'-'+width);
      const qa = JSON.parse(await readFile(base+'.json','utf8'));
      if (qa.overflow > 0 || qa.clipped.length || qa.unnamed.length) findings.push(key+'-'+width);
      const image = await readFile(base+'.png','base64');
      pictures.push(`<figure><figcaption>${width} px</figcaption><img loading="lazy" src="data:image/png;base64,${image}" alt="${title}، عرض ${width}"></figure>`);
      count++;
    }
    cards.push(`<article data-group="${group}"><h2>${title}</h2><div class="pair">${pictures.join('')}</div></article>`);
  }
}
const html = `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>مرور تصویری یس‌پیز</title>
<style>
body{margin:0 auto;max-width:1240px;padding:24px;color:#192333;background:#f1f4f8;font:16px/1.9 Tahoma,Arial,sans-serif}
h1,h2{margin:0}h1{font-size:26px}h2{font-size:19px}nav{display:flex;flex-wrap:wrap;gap:6px;padding:12px 0;position:sticky;top:0;background:#f1f4f8}
button{font:inherit;font-size:14px;background:white;color:inherit;padding:5px 14px;border:1px solid #d6deed;cursor:pointer;border-radius:20px}
button[aria-pressed=true]{background:#184eac;color:white}article{background:white;border-radius:18px;padding:18px;margin:12px 0}
.pair{display:flex;gap:20px;align-items:flex-start;justify-content:center}figure{margin:0;min-width:0}img{max-width:100%;display:block;border:1px solid #dde3ef;border-radius:8px;box-sizing:border-box}
figcaption{direction:ltr;color:#51617b;font:14px/2.5 Arial} @media(max-width:720px){body{padding:10px}.pair{flex-direction:column;align-items:center}nav{position:static}}
</style><h1>مرور تصویری یس‌پیز و یس‌راید</h1>
<p>${cards.length.toLocaleString('fa-IR')} وضعیت در ${count.toLocaleString('fa-IR')} تصویر با حساب‌های آزمایشی. اندازه‌ها عرض مرورگر را نشان می‌دهند. این تصاویر از اجرای محلی Chrome گرفته شده‌اند.</p>
<nav>${['همه',...Object.keys(sections)].map((s,i)=>`<button aria-pressed="${!i}">${s}</button>`).join('')}</nav>
${cards.join('')}<script>
const buttons=document.querySelectorAll('button');
buttons.forEach((b,i)=>b.onclick=()=>{
  buttons.forEach(el=>el.setAttribute('aria-pressed',el===b));
  document.querySelectorAll('article').forEach(el=>el.hidden=i>0&&el.dataset.group!==b.textContent);
  window.scrollTo(0,0);
});
</script></html>`;
await writeFile(join(dir,'review.html'),html);
console.log({ screens:cards.length, count, findings });
