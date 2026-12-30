import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  copyFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const sharp = createRequire(
  new URL('../../yesride/package.json', import.meta.url),
)('sharp');
const ref = resolve(process.env.FIGMA_ARCHIVE);
const out = resolve(process.env.QA_OUT);
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const inventory = json(join(ref, 'inventory.json'));
const frames = inventory.filter((row) => row.f.startsWith('frames/'));
assert.equal(frames.length, 159);
const checks = ['standard', 'narrow'].map((mode) => {
  const root = join(out, mode);
  const rows = readdirSync(root)
    .filter((f) => /^checks-\w+.json$/.test(f) && f !== 'checks-sensors.json')
    .flatMap((f) => json(join(root, f)));
  assert.deepEqual(
    rows.map((r) => r.n).sort((a, b) => a - b),
    frames.map((f) => Number(f.id)),
  );
  return new Map(rows.map((r) => [r.n, r]));
});
mkdirSync(join(out, 'reference'), { recursive: true });
const items = [];
for (const { id, title, caption, f, name } of frames) {
  const n = Number(id);
  assert.match(f, /^frames\/[\w-]+\.png$/);
  const source = join(ref, f);
  const a = 'reference/' + id + '.png',
    b = 'standard/screen-' + n + '.png',
    c = 'narrow/screen-' + n + '.png';
  copyFileSync(source, join(out, a));
  for (const [path, width, height] of [
    [b, 375, 812],
    [c, 320, 620],
  ]) {
    const meta = await sharp(join(out, path)).metadata();
    assert.deepEqual([meta.width, meta.height], [width, height]);
  }
  const pixels = (file) =>
    sharp(join(out, file))
      .resize(375, 812, { fit: 'fill' })
      .flatten({ background: '#fff' })
      .toColourspace('srgb')
      .raw()
      .toBuffer();
  const [left, right] = await Promise.all([pixels(a), pixels(b)]);
  assert.equal(left.length, right.length);
  let sum = 0,
    diff = 0;
  for (let i = 0; i < left.length; i += 3) {
    const d = [0, 1, 2].map((k) => Math.abs(left[i + k] - right[i + k]));
    sum += d[0] + d[1] + d[2];
    if (Math.max(...d) > 32) diff++;
  }
  const overflow = checks.map((m) => m.get(n).widthOverflow);
  assert.ok(
    overflow.every((v) => v <= 2),
    'Overflow ' + id,
  );
  items.push({
    id,
    title,
    caption,
    name,
    a,
    b,
    c,
    overflow,
    meanAbsoluteChannelDifference: +(sum / left.length).toFixed(2),
    differentPixels: diff,
  });
}
writeFileSync(join(out, 'comparisons.json'), JSON.stringify(items, null, 2));
const linkedFrames = [
  40, 137, 84, 40, 27, 82, 25, 49, 50, 63, 25, 31, 48, 37, 32, 87,
];
const kit = inventory
  .filter((row) => row.f.startsWith('ui/'))
  .map(({ id, title, f }, i) => {
    assert.match(f, /^ui\/[\w-]+\.png$/);
    const file = 'reference/' + id + '.png';
    copyFileSync(join(ref, f), join(out, file));
    return { file, id, title, n: linkedFrames[i] };
  });
const doc = `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>مقایسهٔ فریم‌های یس‌راید</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#151617;color:#fff;font:15px/1.8 Tahoma,Arial,sans-serif}
main{max-width:1100px;margin:auto;padding:20px}header,nav,section,figure{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header,nav{justify-content:space-between}section{justify-content:center;align-items:flex-start}
button,select{background:#2b2d2f;color:white;border:1px solid #45474a;padding:8px 16px;border-radius:16px;font:inherit;cursor:pointer;max-width:100%}
button:hover,button[aria-pressed=true]{background:#d3fa38;color:#191b19}figure{margin:0;flex-direction:column;width:min(46%,375px)}img{width:100%;border-radius:16px;box-shadow:0 10px 26px #0004}
h1{font-size:20px;margin:0}a{color:#c9ef39}p,small{color:#bbb}small{display:block}label{cursor:pointer} #status{color:#caf736}
@media(max-width:650px){main{padding:10px}nav{gap:5px}button,select{padding:4px 10px}figure{font-size:12px}}
#kit{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px;margin:20px 0}#kit img{object-fit:contain;height:110px;display:block;background:#ececec;margin-bottom:6px;border-radius:6px}summary{cursor:pointer;margin-top:16px;color:#d3fa38}.overlay{display:grid;justify-items:center}.overlay figure{grid-area:1/1;width:min(375px,100%)}.overlay figcaption{display:none}#blend{accent-color:#d3fa38;vertical-align:middle}#overlay:disabled{opacity:.45}</style>
<main><header><h1>بازبینی یس‌راید</h1><a href="review.html">گالری همهٔ مسیرها</a></header>
<p>نسخهٔ بایگانی‌شدهٔ فیگما و خروجی مرورگر محلی. متن انگلیسی، واحد یورو، رنگ برند، اندازهٔ صفحه‌کلید و حالت آفلاین نقشه در اختلاف پیکسل‌ها اثر دارند.</p>
<nav><button id="prev">قبلی</button><select id="pick" aria-label="انتخاب فریم"></select><button id="next">بعدی</button><button aria-pressed="false" id="mode">نمای باریک و تیره</button></nav>
<p><button id="overlay" aria-pressed="false">روی‌هم‌گذاری</button> <label id="slider" hidden>شفافیت خروجی <input id="blend" type="range" min="0" max="100" value="50"></label></p><p id="status" aria-live="polite"></p><section><figure><figcaption>مرجع فیگما</figcaption><img id="reference" alt="مرجع"></figure><figure><figcaption id="label"></figcaption><img id="actual" alt="خروجی برنامه"></figure></section>
<p id="diff"></p><small>اختلاف پیکسلی مربوط به نمای روشن است و با اختلاف بیشتر از ۳۲ در حداقل یک کانال رنگی محاسبه می‌شود. این عدد درصد پیشرفت یا امتیاز کیفیت طراحی نیست.</small>
<details><summary>اجزای کیت طراحی و صفحهٔ مرتبط</summary><div id="kit"></div></details></main><script>
const items=${JSON.stringify(items).replaceAll('<', '\\u003c')};
const $=id=>document.getElementById(id), pick=$('pick');
items.forEach((item,i)=>pick.add(new Option(item.id+' · '+item.title+' — '+item.caption,i)));
const kit=${JSON.stringify(kit).replaceAll('<', '\\u003c')};
for(const entry of kit){const btn=document.createElement('button'),img=document.createElement('img');img.src=entry.file;img.alt='';img.loading='lazy';btn.append(img,entry.title);btn.onclick=()=>{show(entry.n-1);pick.focus();window.scrollTo(0,0)};$('kit').append(btn)}
let narrow=false;
function overlay(active){
 document.querySelector('section').classList.toggle('overlay',active);
 $('slider').hidden=!active;
 $('overlay').setAttribute('aria-pressed',String(active));
 $('actual').style.opacity=active?Number($('blend').value)/100:1;
}
$('overlay').onclick=()=>overlay($('slider').hidden);
$('blend').oninput=()=>overlay(true);
function show(i){
 $('overlay').disabled=narrow;if(narrow)overlay(false);
 i=(i+items.length)%items.length;const item=items[i];pick.selectedIndex=i;
 history.replaceState(null,'','#'+(i+1));$('reference').src=item.a;$('actual').src=narrow?item.c:item.b;
 $('label').textContent=narrow?'یس‌راید · ۳۲۰ × ۶۲۰':'یس‌راید · ۳۷۵ × ۸۱۲';
 $('status').textContent='فریم '+(i+1).toLocaleString('fa')+' از ۱۵۹ · '+item.caption;
 $('diff').textContent='تعداد پیکسل‌های متفاوت از ۳۰۴٬۵۰۰ پیکسل · '+item.differentPixels.toLocaleString('fa');
}
$('prev').onclick=()=>show(pick.selectedIndex-1);$('next').onclick=()=>show(pick.selectedIndex+1);
$('mode').onclick=()=>{$('mode').setAttribute('aria-pressed',String(narrow=!narrow));show(pick.selectedIndex)};
pick.onchange=()=>show(pick.selectedIndex);show(Math.max(0,Number(location.hash.slice(1))||1)-1)
</script></html>`;
writeFileSync(join(out, 'comparison.html'), doc);
console.log('Compared', items.length, 'pairs, validated both viewports.');
