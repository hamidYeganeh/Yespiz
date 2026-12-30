import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const root = resolve(process.env.QA_OUT || '../../tmp/yesride-qa/results');
const read = file=>JSON.parse(readFileSync(join(root,file),'utf8'));
const items=[];
for(const mode of ['standard','narrow']){
  const rows=[];
  for(const name of readdirSync(join(root,mode)).filter(n=>/^checks-\w+.json$/.test(n))){
    for(const row of read(mode+'/'+name)){
      const path=mode+'/screen-'+row.n+'.png';
      assert.ok(existsSync(join(root,path)),path);
      assert.ok(row.widthOverflow<=2,path);
      rows.push(row.n);
      items.push({mode,group:name.slice(7,-5),path,title:'YesRide · '+row.n,order:row.n});
    }
  }
  assert.deepEqual(rows.sort((a,b)=>a-b),Array.from({length:159},(_,i)=>i+1));
}
for(const file of readdirSync(join(root,'flows')).filter(n=>/^[\w-]+-\d+\.json$/.test(n))){
  const path='flows/'+file.slice(0,-5)+'.png';
  assert.ok(existsSync(join(root,path)),path);
  const x=read('flows/'+file);
  assert.ok(!x.overflow&&!x.unnamed.length&&!x.clipped.length,path);
  const [,title,width]=file.match(/^(.*)-(\d+)\.json$/);
  items.push({title:title.replaceAll('-',' '),path,mode:width==='360'?'small':'large',group:width+' px',order:title.startsWith('ops-')?-1:0});
}
items.sort((a,b)=>a.order-b.order);
const flows=items.length-318;
assert.ok(flows>=100);
console.log('Verified',items.length,'screenshots');
writeFileSync(join(root,'review.html'),`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yespiz · بررسی محلی</title><style>
*{box-sizing:border-box}body{margin:auto;background:#f4f4ef;color:#171912;font:15px/1.9 Tahoma,Arial;max-width:1550px}header{background:#1b1b19;color:white;padding:28px 5%;border-radius:0 0 30px 30px}b{color:#d8ff3b;font:900 23px Arial}h1{font-size:clamp(21px,4vw,36px);margin:7px 0}p{margin:0;max-width:790px}section{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:24px 4%}button,input{cursor:pointer;background:white;border:1px solid #d6d7cd;border-radius:20px;font:inherit;padding:5px 15px}button[aria-pressed=true]{background:#d8ff3b;border-color:#acc700}input{cursor:text;max-width:100%}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:20px;padding:0 4% 48px}main.wide{grid-template-columns:repeat(auto-fill,minmax(min(100%,480px),1fr))}a{display:block;color:inherit;text-decoration:none;background:white;border-radius:18px;padding:12px;box-shadow:0 3px 14px #0000000a}img{width:100%;display:block;border-radius:10px;border:1px solid #eee}strong,small{display:block;direction:ltr}small{color:#626455}strong{font:600 16px/1.5 system-ui;text-transform:capitalize;margin-top:8px}a:hover{outline:2px solid #93ad13}</style>
<header><b>YESPIZ / QA</b><h1>گزارش تصویری تست محلی</h1><p>از هر صفحه دو اندازه ثبت شده است. ${flows} تصویر مسیرهای مرورگر از اجرای محلی چهار نقش و ۳۱۸ تصویر یس‌راید از حالت‌های شبیه‌سازی‌شده‌اند. نقشهٔ آنلاین در تست چیدمان خاموش است. برای دیدن اندازهٔ اصلی، تصویر را باز کنید.</p>${existsSync(join(root,"comparison.html")) ? '<a style="color:#dbfb42" href="comparison.html">مقایسهٔ ۱۵۹ صفحه با فیگما</a>' : ""}</header>
<section><button data-mode="large">مسیرهای کاربر</button><button data-mode="small">عرض ۳۶۰</button><button data-mode="standard">یس‌راید ۳۷۵</button><button data-mode="narrow">یس‌راید ۳۲۰</button><input type="search" placeholder="نام انگلیسی یا شمارهٔ فریم" aria-label="جستجو"><output></output></section><main></main>
<script>const all=${JSON.stringify(items)},main=document.querySelector('main'),search=document.querySelector('input');let mode='large';function show(){
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
 main.className=mode==='large'?'wide':'';
 const q=search.value.trim().toLowerCase().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
 const selected=all.filter(x=>x.mode===mode&&(/^\\d+$/.test(q)?x.order===Number(q):(x.title+' '+x.group).toLowerCase().includes(q)));
 document.querySelector('output').textContent=selected.length.toLocaleString('fa-IR')+' تصویر';
 main.innerHTML=selected.map(x=>'<a href="'+x.path+'" target="_blank" rel="noopener"><img loading="lazy" src="'+x.path+'" alt="'+x.title+'"><strong>'+x.title+'</strong><small>'+x.group+'</small></a>').join('')}
 document.querySelectorAll('button').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;show()});search.oninput=show;show()</script></html>`);
