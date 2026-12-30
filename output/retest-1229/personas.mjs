import {chromium} from '../../apps/backend/browser-test/node_modules/playwright-core/index.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const online=process.env.QA_ONLINE==='1';
const out=resolve(import.meta.dirname,process.env.QA_SITE?'web':online?'configured':process.env.QA_CASH?'cash':'extra');
mkdirSync(out,{recursive:true});
export async function verifyMarkets(url,db,code,first,second) {
  const b=await chromium.launch({channel:'chrome',headless:true});
  const errors=[], rows=[];
  async function make(width,height,locale='en',cookies=true,seed=true){
    const p=await b.newPage({viewport:{width,height},locale,hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
    p.setDefaultTimeout(18000);
    p.on('pageerror',e=>errors.push([new URL(p.url()).pathname,e.message.slice(0,140)]));
    await p.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
    await p.addInitScript(({first,locale,cookies})=>{
      if (!cookies) {
        for (const k of ['sessionStorage','localStorage']) Object.defineProperty(window,k,{get(){throw new DOMException('Storage blocked','SecurityError')}});
        return;
      }
      if(first&&!sessionStorage.getItem('browse-city'))sessionStorage.setItem('browse-city',first);
      if (locale==='de-AT') {
        localStorage.setItem('yespiz-demo-language',locale);
        localStorage.setItem('theme','light');
      }
    },{first:seed?first:null,locale,cookies});
    return p;
  }
  async function shot(p,id,path,delay=950) {
    if(path) await p.goto(url+path,{waitUntil:'domcontentloaded'});
    if(id==='de-menu')await p.locator('.browse-list .card-basket-add').first().waitFor({timeout:15000});
    await p.waitForTimeout(delay);
    await p.evaluate(()=>document.fonts.ready.then(()=>null));
    const row=await p.evaluate(()=>({
      width:innerWidth,lang:document.documentElement.lang,path:location.pathname,overflow:document.documentElement.scrollWidth-innerWidth,
      text:document.body.innerText.replace(/\s+/g,' ').slice(0,680),
      clips:[...document.querySelectorAll('button,a,h1,h2,h3,p,span,label')].filter(el=>el.clientWidth>4&&el.checkVisibility()&&el.scrollWidth>el.clientWidth+3&&getComputedStyle(el).overflowX==='hidden').map(e=>[e.innerText.slice(0,50),e.clientWidth,e.scrollWidth]).slice(0,8),
      controls:[...document.querySelectorAll('input,button,a')].filter(el=>el.checkVisibility()&&el.getBoundingClientRect().width>2&&!el.closest('[inert],[aria-hidden=true]')).map(el=>[el.getAttribute('aria-label')||el.innerText.slice(0,40)||el.placeholder,Math.round(el.getBoundingClientRect().width),Math.round(el.getBoundingClientRect().height)]).slice(0,35)
    }));
    rows.push({id,...row});
    if (['de-menu','menu360','menu768','menu1440','menu'].includes(id)) {
      const labels=await p.locator('.home-shortcuts [data-category] > span:visible').evaluateAll(nodes=>nodes.map(node=>{
        const range=document.createRange();range.selectNodeContents(node);
        const label=range.getBoundingClientRect(), box=node.parentElement.getBoundingClientRect();
        return [node.innerText, label.left>=box.left-1 && label.right<=box.right+1 && label.height<24];
      }));
      rows.at(-1).labels=labels;
      assert.equal(labels.length,4);
      assert.ok(labels.every(x=>x[1]),JSON.stringify(labels));
    }
    console.log(id,row.text.slice(0,100));
    await p.screenshot({path:resolve(out,id+'.png')});
    writeFileSync(resolve(out,'results.json'),JSON.stringify({rows,errors},null,1));
  }
  async function scenario(label,fn){
    try {await fn()} catch(e){console.log(label,e.message.slice(0,360));errors.push([label,e.message.slice(0,230)])}
  }
  try {
    if (process.env.QA_SITE) {
      for (const [width,height,lang] of [[1440,900,'en'],[768,1024,'de-AT'],[360,780,'de-AT']]){
        const page=await make(width,height,lang);
        for (const [key,route] of Object.entries({home:'/',menu:'/menu/',dish:'/menu/2/',profile:'/profile/',help:'/profile/help/',login:'/auth/'})) await scenario(key,()=>shot(page,key+width,route,1300));
        await page.close();
      }
      await db.query("UPDATE markets SET status='PAUSED' WHERE id=$1",[second]);
      assert.deepEqual(errors,[]);
      assert.equal(rows.length,18);
      return;
    }
    if(!process.env.QA_CASH){
    const de=await make(320,620,'de-AT');
    const en=await make(390,844);
    for (const p of [en,de]) await p.route('**/api/v1/resources/payment-methods',r=>r.fulfill({json:{methods:['Stripe','Cash']}}));
    await scenario('ordering',async()=>{
      await shot(de,'de-menu','/menu/',1700);
      await de.locator('.browse-list .card-basket-add').first().tap();
      await shot(de,'de-add');
      const more=de.locator('.browse-list .card-basket-control .rct-btn').last();
      assert.ok(await more.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}),'quantity covered');
      await more.tap();
      assert.equal(await de.locator('.browse-list [role=spinbutton]').first().getAttribute('aria-valuenow'),'2');
      await de.waitForTimeout(2600);
      await shot(de,'de-settled');
      await shot(de,'de-checkout','/payment/');
      await shot(de,'de-basket','/basket/');
    });
    for(const [key,path] of Object.entries({home:'',item:'menu/2/',reviews:'menu/2/reviews/',missing:'menu/3/',orders:'orders/',profile:'profile/',help:'profile/help/',chat:'profile/help/chat/',offers:'profile/offers/',favorites:'profile/favorites/',auth:'auth/',methods:'auth/methods/',forgot:'auth/forgot-password/'}))
      await scenario(key,()=>shot(de,'de-'+key,'/'+path));
    await scenario('loss of service',async()=>{
      await en.route('**/api/v1/menu/**',r=>r.fulfill({status:503,json:{}}));
      await shot(en,'offline','/menu/',2200);
      await en.unroute('**/api/v1/menu/**');
      await en.getByText(/try again|retry/i).first().click();
      await shot(en,'retry');
    });
    await scenario('switch',async()=>{
      await shot(en,'menu','/menu/');
      await en.locator('.browse-list .card-basket-add').first().tap();
      await shot(en,'added');
      await en.locator('[data-choice="Menu for"]').tap();
      await shot(en,'switch');
      await en.locator('[role=option][data-option="'+second+'"]').tap();
      await shot(en,'switched');
      assert.match(await en.innerText('body'),/Prices vary by city.*19.*22/);
      await shot(en,'new-price','/payment/');
      assert.match(await en.innerText('body'),/22/);
    });
    const blocked=await make(360,740,'en',false);
    await scenario('blocked',async()=>{
      await shot(blocked,'no-storage','/menu/',2700);
      await blocked.getByText(/Storage is blocked/).waitFor();
      await blocked.locator('[data-choice="Menu for"]').tap();
      await blocked.locator('[role=option][data-option="'+first+'"]').tap();
      await blocked.locator('.browse-list .card-basket-add').first().tap();
      await blocked.locator('.browse-list [role=spinbutton]').first().waitFor();
      await shot(blocked,'temporary');
      await blocked.reload();
      await shot(blocked,'reloaded',null,2200);
      await blocked.getByText(/Storage is blocked/).waitFor();
      await blocked.locator('[data-choice="Menu for"]').tap();
      await blocked.locator('[role=option][data-option="'+first+'"]').tap();
      await blocked.locator('.browse-list .card-basket-add').first().waitFor();
      await blocked.goto(url+'/auth/sign-up/');
      await blocked.locator('input[type=email]').fill('guest@example.org');
      await blocked.locator('.auth-form button[type=submit]').click();
      await blocked.getByText(/Allow site storage to sign in, or continue as a guest/).waitFor();
      await shot(blocked,'blocked-login');
    });
    }
    const fresh=await make(375,812,'en',true,false);
    fresh.setDefaultTimeout(45000);
    if(!process.env.QA_CASH)await scenario('first visit',async()=>{
      await shot(fresh,'first-menu','/menu/',1600);
      assert.match(await fresh.innerText('body'),/Choose a city to see/);
      await fresh.locator('[data-choice="Menu for"]').tap();
      await fresh.locator('[role=option][data-option="'+first+'"]').tap();
      await fresh.locator('.browse-list .card-basket-add').first().waitFor();
      await fresh.locator('button.catalog-search-trigger:visible').first().tap();
      const input=fresh.locator('.browse-field input').first();
      await input.fill('glutenfrei');
      await input.press('Enter');
      await shot(fresh,'search-empty');
      assert.match(await fresh.innerText('body'),/No verified match/);
      assert.doesNotMatch(await fresh.innerText('body'),/You might like/);
    });
    await scenario('registration',async()=>{
      await fresh.goto(url+'/auth/sign-up/');
      await fresh.locator('input[type=email]').fill('leonie+qa@example.org');
      await fresh.locator('.auth-form button[type=submit]').click();
      const otp=fresh.locator('input[name=otp]');
      await otp.waitFor();
      await otp.fill(code());
      await fresh.locator('input[autocomplete=name]').fill('Léonie Müller-García');
      await fresh.locator('input[autocomplete=address-line1]').fill('Kaiser-Franz-Joseph-Straße 128, Haus B, Tür 17');
      await fresh.locator('.pin-coordinates summary').click();
      await fresh.getByLabel('Latitude').fill('48.5');
      await fresh.getByLabel('Longitude').fill('16.5');
      await fresh.getByText('Set pin',{exact:true}).click();
      await shot(fresh,'long-address');
      const res=fresh.waitForResponse(r=>r.url().endsWith('/account/auth/sign-up')&&r.request().method()==='POST');
      await fresh.getByRole('button',{name:'Create account',exact:true}).click();
      console.log('new account',(await res).status());
      await shot(fresh,'registered',null,1900);
      await shot(fresh,'address-book','/profile/address/',1900);
      await shot(fresh,'member','/profile/',1700);
      if(!process.env.QA_CASH){
        const results=[];
        for (const theme of ['dark','light']) {
          await fresh.evaluate(theme=>localStorage.setItem('theme',theme),theme);
          await shot(fresh,'account-'+theme,'/profile/account/',1900);
          results.push(await fresh.locator('.settings-form label').first().evaluate(label=>{
            const luminance=css=>{
              const c=document.createElement('canvas').getContext('2d');
              c.fillStyle=css;c.fillRect(0,0,1,1);
              const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
              return r*.2126+g*.7152+b*.0722;
            };
            let el=label;
            while(el.parentElement&&getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)') el=el.parentElement;
            const bg=getComputedStyle(el).backgroundColor, fg=getComputedStyle(label).color;
            const x=luminance(bg),y=luminance(fg);
            return {fg,bg,ratio:(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
          }));
        }
        writeFileSync(resolve(out,'contrast.json'),JSON.stringify(results));
        assert.notEqual(results[0].fg,results[1].fg);
        assert.ok(results.every(r=>r.ratio>=4.5));
      }
    });
    if(process.env.QA_CASH){
      if(errors.length)throw Error(JSON.stringify(errors));
      const time={promisedAt:new Date(Date.now()+2400000).toISOString(),expiresAt:new Date(Date.now()+300000).toISOString()};
      const match={...time,status:'reserved',matchRequestId:crypto.randomUUID(),subtotal:1900};
      let attempts=0, matches=0, onlineOnly=true, validKey=false;
      const quoteId=crypto.randomUUID(), reference='YP'+crypto.randomUUID();
      await fresh.route('**/api/v1/resources/payment-methods',r=>r.fulfill({json:{methods:onlineOnly?['Stripe']:['Stripe','Cash']}}));
      await fresh.route('**/api/v1/checkout/match-requests**',r=>{matches++;return r.fulfill({json:match})});
      await fresh.route('**/api/v1/checkout/quotes',r=>r.fulfill({json:{...time,quoteId,sellerName:'Test kitchen',destination:'Haus B',allergens:['example'],total:1900,discount:0,currency:'EUR'}}));
      await fresh.route('**/api/v1/orders',async r=>{
        if(r.request().method()!=='POST') return r.continue();
        attempts++;
        validKey=r.request().postDataJSON().quoteId===quoteId&&r.request().headers()['idempotency-key']===quoteId;
        await new Promise(done=>setTimeout(done,300));
        return r.fulfill({status:201,json:{reference}});
      });
      await fresh.goto(url+'/menu/');
      if(await fresh.locator('[data-choice="Menu for"]').count()&&!(await fresh.locator('.browse-list .card-basket-add').count())){
        await fresh.locator('[data-choice="Menu for"]').tap();
        await fresh.locator('[role=option][data-option="'+first+'"]').tap();
      }
      await fresh.locator('.browse-list .card-basket-add').first().tap();
      await fresh.waitForTimeout(1600);
      if(online){
        onlineOnly=false;
        await shot(fresh,'methods','/payment/',2100);
        const row=fresh.locator('.checkout-row').filter({hasText:'Stripe'}).first();
        await row.click();
        await fresh.locator('.method-options').getByText('Cash on delivery').click();
        await fresh.getByText('Review order',{exact:true}).waitFor();
        await shot(fresh,'cash');
        await fresh.locator('.checkout-row').filter({hasText:'Cash on delivery'}).first().click();
        await fresh.locator('.method-options').getByRole('button',{name:'Stripe',exact:true}).click();
        await fresh.locator('.checkout-actions').getByText('Continue to payment',{exact:true}).click();
        const proceed=fresh.locator('.payment-review').getByRole('button',{name:/Continue to payment/});
        await proceed.waitFor();
        await shot(fresh,'review');
        await proceed.click();
        await fresh.waitForURL(u=>u.pathname.startsWith('/payment/stripe')&&u.searchParams.get('ref')===reference);
        assert.equal(attempts,1);
        assert.ok(validKey);
        writeFileSync(resolve(out,'requests.json'),JSON.stringify({attempts,validKey,matches,redirect:true}));
        await db.query("UPDATE markets SET status='PAUSED' WHERE id=$1",[second]);
        return;
      }
      await shot(fresh,'online-only','/payment/',2100);
      assert.match(await fresh.innerText('body'),/Payments currently unavailable/);
      assert.ok(await fresh.locator('.checkout-actions button').last().isDisabled());
      assert.equal(matches,0);
      onlineOnly=false;
      await shot(fresh,'checkout','/payment/',2100);
      await fresh.getByText('Review order',{exact:true}).click();
      await shot(fresh,'review',null,1600);
      await fresh.getByRole('button',{name:/Place order and pay on delivery/}).dblclick({delay:40});
      await fresh.waitForURL(u=>u.pathname.startsWith('/orders/demo')&&u.searchParams.get('ref')===reference);
      writeFileSync(resolve(out,'requests.json'),JSON.stringify({attempts,validKey,matches,redirect:true}));
      assert.equal(attempts,1);
      assert.ok(validKey);
      assert.deepEqual(errors,[]);
      await db.query("UPDATE markets SET status='PAUSED' WHERE id=$1",[second]);
      return;
    }
    const small=await make(320,620);
    for (const [key,path] of [['admin','/admin'],['business','/business'],['ride','/yesride']]) {
      await scenario(key,async()=>{
        await shot(small,key,path,2500);
        if (key==='ride'){
          await small.locator('[type=tel]').fill('+43664');
          console.log('blocked invalid phone',await small.getByText('Send SMS code').isDisabled());
          await small.locator('[type=tel]').blur();
          await small.getByText(/too short/).waitFor();
        }else{
          await small.getByText('Forgot password?').click();
          await small.locator('#login-email-error').waitFor();
          assert.ok(await small.locator('[type=email]').evaluate(el=>document.activeElement===el));
          await small.locator('[type=email]').fill('wrong.address');
          await small.getByText('Forgot password?').click();
          await small.locator('#login-email-error').waitFor();
          assert.ok(await small.locator('[type=email]').evaluate(el=>document.activeElement===el));
        }
        await shot(small,key+'-invalid');
      });
    }
    const pc=await make(1366,768);
    await shot(pc,'desktop','/menu/');
    await shot(pc,'desktop-auth','/auth/');
    await db.query("UPDATE markets SET status='PAUSED' WHERE id=$1",[second]);
    console.log('captures',rows.length,'exceptions',errors.length);
    const german=rows.find(r=>r.id==='de-reviews').text;
    assert.match(german,/1 Bewertung\)/);
    assert.match(german,/Heute/);
    assert.deepEqual(errors,[]);
  } finally {await b.close()}
}
