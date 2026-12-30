import {chromium} from '../../apps/backend/browser-test/node_modules/playwright-core/index.mjs';
import {resolve} from 'node:path';
import {once} from 'node:events';
import express from '../../apps/backend/node_modules/express/index.js';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome'});
const out=import.meta.dirname;
try{
for (const app of (process.env.DIRECT?['application']:['yesride','application'])) {
 const site=express();
 site.use(express.static(resolve(out,'../../tmp/release1229',app,'android/app/src/main/assets/public')));
 const server=site.listen(0,'127.0.0.1');
 await once(server,'listening');
 const p=await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message.slice(0,60)));p.setDefaultTimeout(17000);
  const port=server.address().port;
  if(process.env.DIRECT==='allowed') await p.context().grantPermissions(['local-network-access'],{origin:'https://localhost'});
  p.on('requestfailed',r=>{if(r.url().includes('/api/v1'))console.log('request failed',new URL(r.url()).pathname,r.failure()?.errorText)});
  p.on('response',r=>{if(r.url().includes('/api/v1'))console.log('response',new URL(r.url()).pathname,r.status())});
  p.on('console',msg=>{if(msg.type()==='error'&&!msg.text().includes('Failed to load resource'))console.log(msg.text().slice(0,230))});
  await p.route(process.env.DIRECT?'https://localhost/**':'**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='https://localhost')return route.fulfill({response:await p.request.get('http://127.0.0.1:'+port+url.pathname+url.search)});
    if(url.origin==='http://localhost:7030')return route.fulfill({response:await p.request.get('http://127.0.0.1:7030'+url.pathname+url.search)});
    return route.abort();
  });
  if(app==='yesride'){
   await p.exposeFunction('sendFixture',async req=>{
    const u=new URL(req.url);
    assert.equal(u.origin,'http://localhost:7030');
    if(u.pathname.endsWith('/trips'))return {status:200,data:[]};
    const response=await fetch('http://127.0.0.1:7030'+u.pathname+u.search,{method:req.method,headers:req.headers,body:req.data&&JSON.stringify(req.data)});
    return {status:response.status,data:await response.json()};
   });
   await p.addInitScript(()=>{window.androidBridge={};window.Capacitor={PluginHeaders:[{name:'CapacitorHttp',methods:[{name:'request',rtype:'promise'}]}],nativePromise:async(n,m,r)=>window.sendFixture(r)}});
   await p.goto('https://localhost/');
   await p.locator('input[type=tel]').fill('+436641234567');
   await p.getByText('Send SMS code').click();await p.locator('input[name=otp]').fill('123456');await p.getByText('Verify number').click();
   await p.getByRole('button',{name:'Profile',exact:true}).click();await p.getByText('Accessibility & settings').click();
   await p.getByText('System notifications',{exact:false}).first().click();
   await p.getByText(/Native notifications are not configured/).waitFor();
   console.log('PASS courier login via local bridge. Push explicitly unavailable.');
  }else{
   await p.goto('https://localhost/menu/');
   await p.locator('[data-choice="Menu for"]').tap();
   await p.locator('[role=option]').filter({hasText:'AT · AT'}).first().tap();
   await p.locator('.browse-list .card-basket-add').first().tap();
   await p.locator('.browse-list [role=spinbutton]').first().waitFor();
   console.log('PASS customer origin https://localhost, choose city and add');
  }
  assert.deepEqual(errors,[]);
 }finally{await p.screenshot({path:resolve(out,app+(process.env.DIRECT?'-direct':'-packaged')+'.png')});await p.close();server.close()}
}
}finally{await browser.close()}
